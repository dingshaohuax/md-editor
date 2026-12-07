import { cellAround } from '@tiptap/pm/tables'
import type { Editor } from '@tiptap/react'
import { renderVizelIcon, VIZEL_BLOCK_MENU_EVENT, type VizelBlockMenuOpenDetail } from '@vizel/core'

export type BlockMenuOpenDetail = VizelBlockMenuOpenDetail & { anchor?: HTMLButtonElement; touch?: boolean }

export function createBlockMenuButton(ownerDocument: Document, label: string, className: string): HTMLButtonElement {
    const button = ownerDocument.createElement('button')
    button.type = 'button'
    button.contentEditable = 'false'
    button.className = `vizel-drag-handle is-visible ${className}`
    button.setAttribute('aria-label', label)
    button.setAttribute('aria-haspopup', 'menu')
    const grip = ownerDocument.createElement('span')
    grip.className = 'vizel-drag-handle-grip'
    grip.setAttribute('aria-hidden', 'true')
    grip.innerHTML = renderVizelIcon('grip', { width: 14, height: 14 })
    button.append(grip)
    return button
}

export function installTouchBlockMenu(editor: Editor, surface: HTMLElement): () => void {
    const editorView = editor.view
    const { dom } = editorView
    const { ownerDocument } = dom
    const browser = ownerDocument.defaultView!
    const viewport = browser.visualViewport
    const button = createBlockMenuButton(ownerDocument, '块菜单', 'md-editor-touch-menu-handle')
    button.hidden = true
    surface.append(button)

    let block: Element | null = null
    let tap: { id: number; x: number; y: number; time: number; block: Element } | null = null
    let frame = 0

    function positionButton() {
        frame = 0
        if (!block || !dom.contains(block)) {
            button.hidden = true
            return
        }
        const rect = block.getBoundingClientRect()
        const editorRect = dom.getBoundingClientRect()
        const top = Math.max(editorRect.top, viewport?.offsetTop ?? 0)
        const bottom = Math.min(editorRect.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? browser.innerHeight))
        button.hidden = rect.bottom <= top || rect.top >= bottom
        if (button.hidden) return

        const taskMarker = block.matches('.vizel-task-item') ? block.querySelector(':scope > label') : null
        const markerRect = taskMarker?.getBoundingClientRect()
        const edge = markerRect?.left ?? (block.closest('.md-editor-table-block') ?? block).getBoundingClientRect().left
        let left = edge - button.offsetWidth
        if (markerRect) {
            // Keep the whole button visible, even when the viewport clips the gutter.
            if (left < (viewport?.offsetLeft ?? 0)) left = markerRect.right
        } else {
            left = Math.max(editorRect.left, left)
        }
        const row = markerRect ?? rect
        button.style.left = `${left}px`
        button.style.top = `${Math.max(top, Math.min(row.top + (row.height - button.offsetHeight) / 2, bottom - button.offsetHeight))}px`
    }

    function schedulePosition() {
        if (!frame && block) frame = browser.requestAnimationFrame(positionButton)
    }

    function onPointerDown(event: PointerEvent) {
        const target = event.target
        if (!(target instanceof browser.Element) || button.contains(target) || target.closest('[data-vizel-block-menu], .md-editor-block-sheet')) return
        block = null
        button.hidden = true
        tap = null
        if (event.pointerType !== 'touch' || !event.isPrimary || !dom.contains(target)) return
        if (target.closest('button, input, textarea, select')) return
        const nested = target.closest('td, th, li')
        const touched = nested && dom.contains(nested) ? nested : target.closest('.md-editor-content > *')
        if (!touched || touched.matches('.md-editor-table-block') || !dom.contains(touched)) return
        tap = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, block: touched }
    }

    function onPointerMove(event: PointerEvent) {
        if (tap?.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 10) tap = null
    }

    function onPointerUp(event: PointerEvent) {
        if (tap?.id !== event.pointerId) return
        const completed = tap
        tap = null
        if (event.timeStamp - completed.time > 500 || Math.hypot(event.clientX - completed.x, event.clientY - completed.y) > 10) return
        block = completed.block
        schedulePosition()
    }

    function onPointerCancel(event: PointerEvent) {
        if (tap?.id === event.pointerId) tap = null
    }

    function openMenu() {
        if (!block || !dom.contains(block) || editor.isDestroyed || !editor.isEditable) return
        const { doc } = editor.state
        const $inside = doc.resolve(editorView.posAtDOM(block, 0))
        const cell = block.matches('td, th') ? cellAround($inside) : null
        const pos = cell?.pos ?? (block.matches('li') && $inside.depth
            ? $inside.before()
            : editorView.posAtDOM(dom, Array.prototype.indexOf.call(dom.childNodes, block)))
        const node = doc.nodeAt(pos)
        if (!node) return
        const detail: BlockMenuOpenDetail = { editor, pos, node, handleRect: button.getBoundingClientRect(), anchor: button, touch: true }
        ownerDocument.dispatchEvent(new CustomEvent(VIZEL_BLOCK_MENU_EVENT, { detail }))
    }

    ownerDocument.addEventListener('pointerdown', onPointerDown, true)
    ownerDocument.addEventListener('pointermove', onPointerMove, true)
    ownerDocument.addEventListener('pointerup', onPointerUp, true)
    ownerDocument.addEventListener('pointercancel', onPointerCancel, true)
    ownerDocument.addEventListener('scroll', schedulePosition, true)
    editor.on('transaction', schedulePosition)
    browser.addEventListener('resize', schedulePosition)
    viewport?.addEventListener('resize', schedulePosition)
    viewport?.addEventListener('scroll', schedulePosition)
    button.addEventListener('click', openMenu)

    return () => {
        ownerDocument.removeEventListener('pointerdown', onPointerDown, true)
        ownerDocument.removeEventListener('pointermove', onPointerMove, true)
        ownerDocument.removeEventListener('pointerup', onPointerUp, true)
        ownerDocument.removeEventListener('pointercancel', onPointerCancel, true)
        ownerDocument.removeEventListener('scroll', schedulePosition, true)
        editor.off('transaction', schedulePosition)
        browser.removeEventListener('resize', schedulePosition)
        viewport?.removeEventListener('resize', schedulePosition)
        viewport?.removeEventListener('scroll', schedulePosition)
        browser.cancelAnimationFrame(frame)
        button.remove()
    }
}
