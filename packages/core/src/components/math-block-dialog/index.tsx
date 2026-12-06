import { Switch } from '@base-ui/react/switch'
import katex from 'katex'
import type { MathTypeEditorProps } from 'react-mathtype-editor'
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import EditorDialog from '../editor-dialog'
import { canUseInlineMath } from '../../extensions/inline-math'
import { mathRenderOptions } from '../../extensions/math-block'
import type { MathKind } from '../../extensions/math-edit'

export type MathDraft = {
    kind: MathKind
    latex?: string
    blockAllowed?: boolean
    apply: (latex: string, kind: MathKind) => boolean
}

export default function MathBlockDialog({ draft, onClose }: { draft: MathDraft; onClose: () => void }) {
    const bodyRef = useRef<HTMLDivElement>(null)
    const keyboardHost = useRef<HTMLDivElement>(null)
    const [Widget, setWidget] = useState<ComponentType<MathTypeEditorProps> | null>(null)
    const [value, setValue] = useState(draft.latex ?? '')
    const [kind, setKind] = useState(draft.kind)
    const [error, setError] = useState('')
    const inserting = draft.latex === undefined
    const confirmLabel = inserting ? '插入' : '保存'
    const dialogLabel = inserting ? '插入公式' : '编辑公式'
    const latex = value.trim()

    useEffect(() => {
        const host = keyboardHost.current
        const browser = host?.ownerDocument.defaultView
        if (!host || !browser) return

        let cancelled = false
        let restoreKeyboard: (() => void) | undefined

        void Promise.all([import('react-mathtype-editor'), import('mathlive')]).then(([widget, { MathfieldElement }]) => {
            if (cancelled) return

            MathfieldElement.soundsDirectory = null
            const keyboard = browser.mathVirtualKeyboard
            const previousContainer = keyboard.container
            // The keyboard must be inside the modal to receive touch events.
            keyboard.container = host
            restoreKeyboard = () => {
                if (keyboard.container !== host) return
                keyboard.hide()
                keyboard.container = previousContainer?.isConnected ? previousContainer : host.ownerDocument.body
            }
            setWidget(() => widget.default)
        }).catch(() => {
            if (!cancelled) setError('公式编辑器加载失败，请关闭后重试。')
        })

        return () => {
            cancelled = true
            restoreKeyboard?.()
        }
    }, [])

    useLayoutEffect(() => {
        if (!Widget) return
        const palette = bodyRef.current?.querySelector<HTMLElement>('.tabs-content')
        const browser = palette?.ownerDocument.defaultView
        if (!palette || !browser) return

        const fitPreviews = () => {
            const previews = palette.querySelectorAll<HTMLElement>('.kataxBody > .katex')
            const sizes = Array.from(previews, (preview) => {
                const tile = preview.parentElement!
                const { paddingLeft, paddingRight } = browser.getComputedStyle(tile)
                const available = tile.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
                // offsetWidth measures the formula at its natural size, before CSS zoom.
                const width = preview.offsetWidth
                const zoom = available > 0 && width > available ? String(available / width) : ''
                return { preview, zoom }
            })
            for (const { preview, zoom } of sizes) preview.style.zoom = zoom
        }

        fitPreviews()
        const resize = new ResizeObserver(fitPreviews)
        resize.observe(palette)
        const categories = new MutationObserver(fitPreviews)
        categories.observe(palette, { childList: true })
        const { fonts } = palette.ownerDocument
        fonts.addEventListener('loadingdone', fitPreviews)
        return () => {
            resize.disconnect()
            categories.disconnect()
            fonts.removeEventListener('loadingdone', fitPreviews)
        }
    }, [Widget])

    function submit() {
        if (!latex) return
        if (/\\placeholder\b/.test(latex)) {
            setError('请填完公式里的空格。')
            return
        }
        if (kind === 'inline' && !canUseInlineMath(latex)) {
            setError('当前公式无法保存为行内格式，请调整 LaTeX 或选择独立块。')
            return
        }
        try {
            katex.renderToString(latex, { ...mathRenderOptions, displayMode: kind === 'block' })
        } catch {
            setError('无法解析公式，请检查 LaTeX 语法。')
            return
        }
        if (draft.apply(latex, kind)) onClose()
        else setError('公式所在位置已变化，请关闭后重试。')
    }

    return (
        <EditorDialog
            className="md-editor-math-dialog"
            label={dialogLabel}
            title={!Widget && error ? dialogLabel : undefined}
            headerStart={!Widget && !error && <p role="status">正在加载公式编辑器…</p>}
            confirmLabel={confirmLabel}
            confirmDisabled={!Widget || !latex}
            onConfirm={submit}
            onDismiss={onClose}
            onCancel={(event) => {
                const keyboard = event.currentTarget.ownerDocument.defaultView?.mathVirtualKeyboard
                if (keyboard?.visible) {
                    event.preventDefault()
                    keyboard.hide()
                }
            }}
        >
            {({ header, actions }) => (
                <>
                    <div className="md-editor-math-body" ref={bodyRef}>
                        {Widget ? (
                            <Widget
                                defaultValue={draft.latex}
                                toolbarActions={actions}
                                editorControls={(
                                    <Switch.Root
                                        className="md-editor-math-inline"
                                        aria-label="行内公式"
                                        checked={kind === 'inline'}
                                        disabled={draft.blockAllowed === false}
                                        onCheckedChange={(checked) => {
                                            setKind(checked ? 'inline' : 'block')
                                            setError('')
                                        }}
                                    >
                                        <span>行内</span>
                                        <span className="md-editor-math-inline-track" aria-hidden="true">
                                            <Switch.Thumb className="md-editor-math-inline-thumb" />
                                        </span>
                                    </Switch.Root>
                                )}
                                onChange={(next) => {
                                    setValue(next)
                                    setError('')
                                }}
                            />
                        ) : header}
                    </div>
                    {error && <p className="md-editor-math-error" role="alert">{error}</p>}
                    <div className="md-editor-math-keyboard" ref={keyboardHost} />
                </>
            )}
        </EditorDialog>
    )
}
