import type { MermaidWysiwygEditor } from '@visimer/core'
import type { MermaidCanvasView } from '@visimer/dom'
import { useContext, useEffect, useId, useRef, useState } from 'react'
import { LuCheck, LuCodeXml, LuLink2, LuPlus, LuWorkflow, LuX } from 'react-icons/lu'
import CodeCopyButton from './code-copy-button'
import { EditorControlsContext } from './editor-controls'

type DiagramToolbarProps = {
    readCode: () => string
    applyCode: (previous: string, next: string) => boolean
    onEditSource: () => void
}

type FlowchartDialogProps = {
    source: string
    onApply: (code: string) => boolean
    onCancel: () => void
}

function mountChildNodeAction(canvas: MermaidCanvasView, Editor: typeof MermaidWysiwygEditor) {
    const { container, editor } = canvas
    const button = container.ownerDocument.createElement('button')
    button.type = 'button'
    button.className = 'mw-popover-btn'
    button.title = '添加子节点'
    button.setAttribute('aria-label', button.title)
    button.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="6" r="3" />
            <path d="M6 3v12M15 6a9 9 0 0 0-9 9m12 0v6m-3-3h6" />
        </svg>`
    let active = true

    const selectedNode = () => {
        const [entity, ...others] = editor.selection
        return others.length === 0 && entity?.startsWith('node:') ? entity : null
    }

    button.addEventListener('click', async () => {
        const parent = selectedNode()
        if (!parent) return

        // Apply both edits together so undo never leaves an isolated child.
        const draft = new Editor({ code: editor.code })
        const child = draft.dispatch({ type: 'addNode', shape: 'rect', label: '新节点' })?.created?.[0]
        if (!child || !draft.dispatch({ type: 'connect', source: parent.slice(5), target: child.slice(5) })) return

        canvas.setTool('select')
        editor.setCode(draft.code, 'canvas')
        editor.setSelection([child], 'canvas')
        await canvas.render()
        if (active && !canvas.renderError) canvas.editEntityLabel(child)
    })

    // Visimer rebuilds its node popover on selection, zoom and redraw.
    const observer = new MutationObserver(() => {
        const popover = container.querySelector<HTMLElement>('.mw-popover')
        if (!popover || !selectedNode() || button.parentElement === popover) return
        const duplicate = popover.querySelector<HTMLButtonElement>('button[title="Duplicate"]')
        if (duplicate) {
            duplicate.title = '复制节点'
            duplicate.setAttribute('aria-label', '复制节点')
        }
        popover.prepend(button)
        const inset = popover.offsetWidth / 2 + 4
        const left = Number.parseFloat(popover.style.left)
        if (Number.isFinite(left) && container.clientWidth >= inset * 2) {
            popover.style.left = `${Math.min(Math.max(left, inset), container.clientWidth - inset)}px`
        }
    })
    observer.observe(container, { childList: true, subtree: true })

    return () => {
        active = false
        observer.disconnect()
        button.remove()
    }
}

function FlowchartDialog({ source, onApply, onCancel }: FlowchartDialogProps) {
    const headingId = useId()
    const dialogRef = useRef<HTMLDialogElement>(null)
    const hostRef = useRef<HTMLDivElement>(null)
    const canvasRef = useRef<MermaidCanvasView | null>(null)
    const [ready, setReady] = useState(false)
    const [connecting, setConnecting] = useState(false)
    const [preparingConnection, setPreparingConnection] = useState(false)
    const [applying, setApplying] = useState(false)
    const [error, setError] = useState('')

    useEffect(() => {
        const dialog = dialogRef.current
        const host = hostRef.current
        if (!dialog || !host) return
        dialog.showModal()
        let cancelled = false
        let destroyCanvas: (() => void) | undefined

        void Promise.all([import('@visimer/core'), import('@visimer/dom'), import('mermaid')]).then(([core, dom, { default: mermaid }]) => {
            if (cancelled) return

            const editor = new core.MermaidWysiwygEditor({ code: source })
            if (!editor.result.flowchart) {
                setError('此画布用于编辑 Mermaid 流程图。其他图表可通过「编辑源码」修改。')
                return
            }

            const canvas = new dom.MermaidCanvasView({
                editor,
                container: host,
                mermaid,
                mermaidConfig: {
                    securityLevel: 'strict',
                    suppressErrorRendering: true,
                    theme: host.closest('[data-vizel-theme="dark"]') ? 'dark' : 'default',
                },
                panZoom: true,
            })
            canvasRef.current = canvas
            const destroyChildNodeAction = mountChildNodeAction(canvas, core.MermaidWysiwygEditor)
            const offRender = canvas.on('render', ({ ok }) => {
                setReady(ok)
                setError(ok ? '' : '预览失败，请检查 Mermaid 源码。')
            })
            const offToolChange = canvas.on('toolChange', (tool) => setConnecting(tool === 'connect'))
            destroyCanvas = () => {
                destroyChildNodeAction()
                offRender()
                offToolChange()
                canvas.destroy()
            }
        }).catch(() => {
            if (!cancelled) setError('流程图编辑器加载失败，请关闭后重试。')
        })

        return () => {
            cancelled = true
            canvasRef.current = null
            destroyCanvas?.()
            dialog.close()
        }
    }, [source])

    async function toggleConnection() {
        const canvas = canvasRef.current
        if (!canvas || preparingConnection) return
        if (canvas.currentTool === 'connect') {
            canvas.setTool('select')
            return
        }

        // A redraw replaces the SVG, which would interrupt pointer capture while connecting nodes.
        setPreparingConnection(true)
        await canvas.render()
        if (canvasRef.current !== canvas) return
        setPreparingConnection(false)
        if (!canvas.renderError) canvas.setTool('connect')
    }

    async function apply() {
        const canvas = canvasRef.current
        if (!canvas || applying) return
        setApplying(true)
        const code = canvas.editor.code
        const valid = await canvas.validate()
        if (canvasRef.current !== canvas) return
        setApplying(false)
        if (!valid || canvas.editor.code !== code) {
            setError('画布内容有变化或语法错误，请检查后再应用。')
            return
        }
        if (!onApply(code)) setError('图块已更新，请重新打开后再编辑。')
    }

    return (
        <dialog
            ref={dialogRef}
            className="md-editor-flowchart-dialog"
            aria-labelledby={headingId}
            onCancel={(event) => {
                event.preventDefault()
                onCancel()
            }}
            onKeyDownCapture={(event) => {
                const { target } = event
                if (event.key === 'Escape' && target instanceof Element && hostRef.current?.contains(target) &&
                    target.closest('input, textarea, [contenteditable="true"]')) event.preventDefault()
            }}
        >
            <header className="md-editor-flowchart-bar">
                <h2 id={headingId}>编辑流程图</h2>
                <div className="md-editor-flowchart-tools">
                    <button type="button" aria-label="添加节点" title="添加节点" disabled={!ready} onClick={() => canvasRef.current?.addNode('rect', '新节点')}>
                        <LuPlus aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        aria-label="连线"
                        title={connecting ? '退出连线' : '连线（从起点拖到终点）'}
                        disabled={!ready || preparingConnection}
                        aria-pressed={connecting}
                        onClick={toggleConnection}
                    >
                        <LuLink2 aria-hidden="true" />
                    </button>
                </div>
                <div className="md-editor-flowchart-actions">
                    <button type="button" aria-label="应用" title="应用" disabled={!ready || applying} onClick={apply}><LuCheck aria-hidden="true" /></button>
                    <button type="button" aria-label="取消" title="取消" onClick={onCancel}><LuX aria-hidden="true" /></button>
                </div>
            </header>
            <div className="md-editor-flowchart-stage">
                <div ref={hostRef} className="md-editor-flowchart-canvas" aria-label="流程图画布" />
                {!ready && !error && <p className="md-editor-flowchart-status" role="status">正在加载流程图…</p>}
                {error && <p className="md-editor-flowchart-status" role="alert">{error}</p>}
            </div>
        </dialog>
    )
}

export default function DiagramToolbar({ readCode, applyCode, onEditSource }: DiagramToolbarProps) {
    const controls = useContext(EditorControlsContext)
    const [source, setSource] = useState<string | null>(null)

    useEffect(() => {
        if (controls?.editable === false) setSource(null)
    }, [controls?.editable])

    return (
        <>
            <button
                type="button"
                className="md-editor-diagram-edit"
                aria-label="编辑流程图"
                title="编辑流程图"
                onClick={() => setSource(readCode())}
            >
                <LuWorkflow aria-hidden="true" />
            </button>
            <button
                type="button"
                className="md-editor-diagram-edit"
                aria-label="编辑源码"
                title="编辑源码"
                onClick={onEditSource}
            >
                <LuCodeXml aria-hidden="true" />
            </button>
            <CodeCopyButton label="复制 Mermaid 源码" readCode={readCode} />
            {source !== null && controls?.editable !== false && (
                <FlowchartDialog
                    source={source}
                    onCancel={() => setSource(null)}
                    onApply={(code) => {
                        if (!applyCode(source, code)) return false
                        setSource(null)
                        return true
                    }}
                />
            )}
        </>
    )
}
