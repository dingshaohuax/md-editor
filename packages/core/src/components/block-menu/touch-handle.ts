import type { DragHandlePlugin } from '@tiptap/extension-drag-handle'
import type { EditorView } from '@tiptap/pm/view'
import { placeTextCaret } from '../../extensions/inline-caret.ts'
import { blockHandlePosition, customBlockPosition, isBlockPadding, selectBlockOnPadding } from '../editor/block-selection.ts'

type DragHandle = ReturnType<typeof DragHandlePlugin>
const touchHandleDelay = 80
const touchControl = 'button, a[href], label, input, textarea, select, [role="button"], [role="tab"], [role="menuitem"]'

// 浏览器可能把触点吸附到附近的控件，后续鼠标事件的坐标也会跟着改变。
function touchTarget(view: EditorView, target: Element, x: number, y: number) {
    const editor = view.dom.closest('.md-editor-theme')
    if (!editor || target.closest('.md-editor-theme') !== editor) return target
    // 紧贴块左侧的小数坐标可能被向右取整到边框上。
    const hit = view.root.elementFromPoint(Math.floor(x), y)
    if (!hit || target.contains(hit)) return target
    // 图标、文字和标签都属于各自的控件。
    if (target.closest(touchControl)?.contains(hit) || target.closest('label')?.contains(hit)) return target
    // 图片和附件已按可见内容的边界定位光标，外层可能远宽于内容。
    if (view.editable && hit.contains(target) && hit.matches('[data-resize-container], .md-editor-attachment')) return target
    return hit
}

export function isCalloutHeaderGap(event: MouseEvent): boolean {
    const target = event.target as Element | null
    if (!target?.classList?.contains('md-editor-callout')) return false

    const header = target.querySelector(':scope > .md-editor-callout-header')
    const body = target.querySelector(':scope > .md-editor-callout-body')
    return !!header && !!body && event.clientY >= header.getBoundingClientRect().bottom && event.clientY < body.getBoundingClientRect().top
}

export function installTouchHandle(view: EditorView, handle: HTMLButtonElement, dragHandle: DragHandle, setPointerX: (x: number) => void): () => void {
    const { dom } = view
    const { ownerDocument } = dom
    const browser = ownerDocument.defaultView!
    const viewport = browser.visualViewport
    let tap: { id: number; x: number; y: number; time: number; target: Element } | null = null
    let redirectedId: number | null = null
    let timer: number | undefined
    let frame = 0

    function cancelTap() {
        tap = null
        browser.clearTimeout(timer)
        timer = undefined
    }

    function onPointerDown(event: PointerEvent) {
        cancelTap()
        if (event.pointerType !== 'touch' || !event.isPrimary || view.isDestroyed) return
        redirectedId = null
        if (!(event.target instanceof browser.Element)) return
        const { clientX: x, clientY: y } = event
        const target = touchTarget(view, event.target, x, y)
        if (target !== event.target) {
            event.preventDefault()
            event.stopPropagation()
            redirectedId = event.pointerId
        }
        if (handle.contains(target) || target.closest('[data-vizel-block-menu], .md-editor-block-sheet')) return

        handle.setAttribute('data-md-editor-touch', '')
        dragHandle.clearTarget()
        if (target.closest('.md-editor-content') !== dom || target.closest('button, input, textarea, select')) return
        if (redirectedId !== null && target.closest(touchControl)) return
        if (view.state.schema.nodes.customBlock && target.closest('[data-md-editor-custom-block]') &&
            (target.closest('a, label, [role="button"]') || target.closest('[contenteditable="true"]') !== dom)) return
        tap = { id: event.pointerId, x, y, time: event.timeStamp, target }
    }

    // 取消 pointerdown 后 Chrome 仍会向吸附的按钮发送 click。
    function onClick(event: MouseEvent) {
        if (redirectedId === null || !('pointerId' in event) || event.pointerId !== redirectedId) return
        redirectedId = null
        event.preventDefault()
        event.stopPropagation()
    }

    function onPointerMove(event: PointerEvent) {
        if (event.pointerType !== 'touch' && handle.hasAttribute('data-md-editor-touch') && !handle.hasAttribute('aria-expanded')) {
            cancelTap()
            handle.removeAttribute('data-md-editor-touch')
            handle.removeAttribute('data-md-editor-handle-offscreen')
            dragHandle.clearTarget()
        }
        if (tap?.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 10) tap = null
    }

    function onPointerUp(event: PointerEvent) {
        if (event.pointerId === redirectedId) event.stopPropagation()
        if (tap?.id !== event.pointerId) return
        const { x, y, time, target } = tap
        tap = null
        if (!view.editable || view.composing || event.defaultPrevented ||
            event.timeStamp - time > 500 || Math.hypot(event.clientX - x, event.clientY - y) > 10) return
        if (event.pointerId === redirectedId && !selectBlockOnPadding(view, event, target)) {
            // 原生点击已取消，按实际落点恢复正文光标。
            if (target.closest('[contenteditable]') !== dom) return
            const hit = view.posAtCoords({ left: x, top: y })
            if (!hit || !view.state.doc.resolve(hit.pos).parent.inlineContent) return
            placeTextCaret(view, hit.pos)
        }

        // 留白按最终光标定位，正文按触点命中列表项、表格单元格等嵌套块。
        const { doc } = view.state
        const fromSelection = target === dom || isBlockPadding(target)
        timer = browser.setTimeout(() => {
            timer = undefined
            if (view.isDestroyed || !view.editable || view.composing || view.state.doc !== doc) return
            setPointerX(x)
            const pos = fromSelection ? blockHandlePosition(view.state.selection) : customBlockPosition(view, target) ?? { x, y }
            if (pos !== undefined) dragHandle.updateTarget(view, pos)
        }, touchHandleDelay)
    }

    function scheduleRefresh() {
        if (frame || !handle.hasAttribute('data-md-editor-touch')) return
        frame = browser.requestAnimationFrame(() => {
            frame = 0
            dragHandle.refreshTarget(view)
        })
    }

    const listeners = new browser.AbortController()
    const { signal } = listeners
    const capture = { capture: true, signal }
    ownerDocument.addEventListener('pointerdown', onPointerDown, capture)
    ownerDocument.addEventListener('click', onClick, capture)
    ownerDocument.addEventListener('pointermove', onPointerMove, capture)
    ownerDocument.addEventListener('pointerup', onPointerUp, capture)
    ownerDocument.addEventListener('pointercancel', cancelTap, capture)
    for (const type of ['keydown', 'beforeinput', 'compositionstart']) dom.addEventListener(type, cancelTap, capture)
    for (const surface of [ownerDocument, viewport]) {
        surface?.addEventListener('scroll', cancelTap, capture)
        surface?.addEventListener('scroll', scheduleRefresh, capture)
    }
    browser.addEventListener('resize', scheduleRefresh, { signal })
    viewport?.addEventListener('resize', scheduleRefresh, { signal })

    return () => {
        cancelTap()
        listeners.abort()
        browser.cancelAnimationFrame(frame)
    }
}
