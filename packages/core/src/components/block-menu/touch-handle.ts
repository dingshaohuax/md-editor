import type { DragHandlePlugin } from '@tiptap/extension-drag-handle'
import type { EditorView } from '@tiptap/pm/view'
import { customBlockPosition, isBlockPadding, selectBlockOnPadding } from '../editor/block-selection.ts'

type DragHandle = ReturnType<typeof DragHandlePlugin>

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
    let tap: { id: number; x: number; y: number; time: number } | null = null
    let outsideToolbarId: number | null = null
    let frame = 0

    function onPointerDown(event: PointerEvent) {
        if (event.pointerType !== 'touch' || !event.isPrimary || view.isDestroyed) return
        const target = event.target
        if (!(target instanceof browser.Element) || handle.contains(target) || target.closest('[data-vizel-block-menu], .md-editor-block-sheet')) return

        handle.setAttribute('data-md-editor-touch', '')
        dragHandle.clearTarget()
        tap = null
        outsideToolbarId = null
        if (!dom.contains(target)) return
        // This listener runs before NodeView.stopEvent, including touches in a nested editor.
        if (view.state.schema.nodes.customBlock && target.closest('.md-editor-content') !== dom) return
        // Chrome 会把工具栏附近的触点吸附到栏内，并改写后续 mousedown 的坐标。
        const outsideToolbar = view.editable && !view.composing && !!target.closest('.md-editor-code-toolbar, .md-editor-tab-bar') &&
            view.root.elementFromPoint(event.clientX, event.clientY) === dom
        // 等 mousedown 定位光标或选中整块后再显示手柄，避免手柄抢走这次点击。
        if (!outsideToolbar && (isBlockPadding(target) || target.closest('button, input, textarea, select'))) return
        if (view.state.schema.nodes.customBlock && target.closest('[data-md-editor-custom-block]') &&
            (target.closest('a, label, [role="button"]') || target.closest('[contenteditable="true"]') !== dom)) return
        if (outsideToolbar) {
            event.preventDefault()
            event.stopPropagation()
            outsideToolbarId = event.pointerId
        }
        tap = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp }
    }

    // 取消 pointerdown 后 Chrome 仍会向吸附的按钮发送 click。
    function onClick(event: MouseEvent) {
        if (outsideToolbarId === null || !('pointerId' in event) || event.pointerId !== outsideToolbarId) return
        outsideToolbarId = null
        event.preventDefault()
        event.stopPropagation()
    }

    function onPointerMove(event: PointerEvent) {
        if (event.pointerType !== 'touch' && handle.hasAttribute('data-md-editor-touch') && !handle.hasAttribute('aria-expanded')) {
            handle.removeAttribute('data-md-editor-touch')
            handle.removeAttribute('data-md-editor-handle-offscreen')
            dragHandle.clearTarget()
        }
        if (tap?.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 10) tap = null
    }

    function onPointerUp(event: PointerEvent) {
        if (tap?.id !== event.pointerId) return
        const { x, y, time } = tap
        tap = null
        if (event.timeStamp - time > 500 || Math.hypot(event.clientX - x, event.clientY - y) > 10) return
        setPointerX(x)
        if (event.pointerId === outsideToolbarId && selectBlockOnPadding(view, event, dom)) {
            const { $from } = view.state.selection
            if ($from.depth) dragHandle.updateTarget(view, $from.before())
            return
        }
        const target = view.state.schema.nodes.customBlock && view.root.elementFromPoint(x, y)
        dragHandle.updateTarget(view, (target && customBlockPosition(view, target)) ?? { x, y })
    }

    function onPointerCancel(event: PointerEvent) {
        if (tap?.id === event.pointerId) tap = null
    }

    function scheduleRefresh() {
        if (frame || !handle.hasAttribute('data-md-editor-touch')) return
        frame = browser.requestAnimationFrame(() => {
            frame = 0
            dragHandle.refreshTarget(view)
        })
    }

    ownerDocument.addEventListener('pointerdown', onPointerDown, true)
    dom.addEventListener('click', onClick, true)
    ownerDocument.addEventListener('pointermove', onPointerMove, true)
    ownerDocument.addEventListener('pointerup', onPointerUp, true)
    ownerDocument.addEventListener('pointercancel', onPointerCancel, true)
    ownerDocument.addEventListener('scroll', scheduleRefresh, true)
    browser.addEventListener('resize', scheduleRefresh)
    viewport?.addEventListener('resize', scheduleRefresh)
    viewport?.addEventListener('scroll', scheduleRefresh)

    return () => {
        ownerDocument.removeEventListener('pointerdown', onPointerDown, true)
        dom.removeEventListener('click', onClick, true)
        ownerDocument.removeEventListener('pointermove', onPointerMove, true)
        ownerDocument.removeEventListener('pointerup', onPointerUp, true)
        ownerDocument.removeEventListener('pointercancel', onPointerCancel, true)
        ownerDocument.removeEventListener('scroll', scheduleRefresh, true)
        browser.removeEventListener('resize', scheduleRefresh)
        viewport?.removeEventListener('resize', scheduleRefresh)
        viewport?.removeEventListener('scroll', scheduleRefresh)
        browser.cancelAnimationFrame(frame)
    }
}
