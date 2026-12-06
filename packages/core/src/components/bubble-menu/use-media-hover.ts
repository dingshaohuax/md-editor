import type { Editor } from '@tiptap/react'
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

const frameSelector = '[data-resize-container][data-node="image"], [data-node="audio"], [data-node="video"]'
const resizingSelector = '[data-resize-state="true"], [data-media-resizing]'
const closeDelay = 170

function frameAt(target: EventTarget | null, editorDom: HTMLElement): HTMLElement | null {
    const browser = editorDom.ownerDocument.defaultView
    if (!browser || !(target instanceof browser.Element)) return null

    const frame = target.closest<HTMLElement>(frameSelector)
    return frame?.closest('.md-editor-content') === editorDom ? frame : null
}

function containsTarget(element: HTMLElement | null, target: EventTarget | null): boolean {
    const browser = element?.ownerDocument.defaultView
    return !!(element && browser && target instanceof browser.Node && element.contains(target))
}

export function useMediaHover(editor: Editor, menuRef: RefObject<HTMLElement | null>, enabled: boolean) {
    const [hoveredFrame, setHoveredFrame] = useState<HTMLElement | null>(null)
    const [showSelectionActions, setShowSelectionActions] = useState(true)
    const frame = useRef<HTMLElement | null>(null)
    const overFrame = useRef(false)
    const overMenu = useRef(false)
    const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

    const cancelClose = useCallback(() => {
        if (closeTimer.current === null) return
        clearTimeout(closeTimer.current)
        closeTimer.current = null
    }, [])

    const clearHover = useCallback(() => {
        cancelClose()
        frame.current = null
        overFrame.current = false
        overMenu.current = false
        setHoveredFrame(null)
    }, [cancelClose])

    const scheduleClose = useCallback(() => {
        cancelClose()
        const target = frame.current
        if (!target || overFrame.current || overMenu.current) return

        closeTimer.current = setTimeout(() => {
            closeTimer.current = null
            if (frame.current !== target || overFrame.current || overMenu.current || target.matches(resizingSelector)) return
            const menu = menuRef.current
            const root = menu?.getRootNode() as Document | ShadowRoot | undefined
            if (!containsTarget(menu, root?.activeElement ?? target.ownerDocument.activeElement)) clearHover()
        }, closeDelay)
    }, [cancelClose, clearHover, menuRef])

    useEffect(() => {
        clearHover()
        if (!enabled || editor.isDestroyed) return

        const { dom } = editor.view
        const { ownerDocument } = dom
        const browser = ownerDocument.defaultView

        function showFrame(next: HTMLElement) {
            setShowSelectionActions(false)
            cancelClose()
            overFrame.current = true
            overMenu.current = false
            if (frame.current === next) return
            frame.current = next
            setHoveredFrame(next)
        }

        function handlePointerOver(event: PointerEvent) {
            if (!editor.isEditable || event.pointerType !== 'mouse' || event.buttons !== 0) return
            const next = frameAt(event.target, dom)
            if (next) showFrame(next)
        }

        function handlePointerOut(event: PointerEvent) {
            const current = frame.current
            if (event.pointerType !== 'mouse' || !current || frameAt(event.target, dom) !== current ||
                containsTarget(current, event.relatedTarget)) return

            overFrame.current = false
            overMenu.current = containsTarget(menuRef.current, event.relatedTarget)
            scheduleClose()
        }

        function handlePointerDown(event: PointerEvent) {
            const path = event.composedPath()
            if (menuRef.current && path.includes(menuRef.current)) return
            if (path.includes(dom)) {
                const mouse = event.pointerType === 'mouse'
                const next = mouse ? frameAt(event.target, dom) : null
                if (next) {
                    showFrame(next)
                    return
                }
                setShowSelectionActions(!mouse)
            }
            clearHover()
        }

        function handlePointerRelease(event: PointerEvent) {
            const current = frame.current
            if (event.pointerType !== 'mouse' || !current?.matches(resizingSelector)) return
            const root = dom.getRootNode() as Document | ShadowRoot
            const hit = root.elementFromPoint(event.clientX, event.clientY)
            overFrame.current = containsTarget(current, hit)
            overMenu.current = containsTarget(menuRef.current, hit)
            scheduleClose()
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.target === dom) setShowSelectionActions(true)
        }

        function handleFocusIn(event: FocusEvent) {
            if (containsTarget(menuRef.current, event.target)) cancelClose()
            else scheduleClose()
        }

        function clearDetachedFrame() {
            if (frame.current && !dom.contains(frame.current)) clearHover()
        }

        dom.addEventListener('pointerover', handlePointerOver)
        dom.addEventListener('pointerout', handlePointerOut)
        dom.addEventListener('keydown', handleKeyDown)
        ownerDocument.addEventListener('pointerdown', handlePointerDown, true)
        ownerDocument.addEventListener('pointerup', handlePointerRelease, true)
        ownerDocument.addEventListener('pointercancel', handlePointerRelease, true)
        ownerDocument.addEventListener('focusin', handleFocusIn, true)
        browser?.addEventListener('blur', clearHover)
        editor.on('transaction', clearDetachedFrame)
        return () => {
            cancelClose()
            dom.removeEventListener('pointerover', handlePointerOver)
            dom.removeEventListener('pointerout', handlePointerOut)
            dom.removeEventListener('keydown', handleKeyDown)
            ownerDocument.removeEventListener('pointerdown', handlePointerDown, true)
            ownerDocument.removeEventListener('pointerup', handlePointerRelease, true)
            ownerDocument.removeEventListener('pointercancel', handlePointerRelease, true)
            ownerDocument.removeEventListener('focusin', handleFocusIn, true)
            browser?.removeEventListener('blur', clearHover)
            editor.off('transaction', clearDetachedFrame)
        }
    }, [editor, enabled, menuRef, cancelClose, clearHover, scheduleClose])

    function onMenuPointerEnter(event: ReactPointerEvent<HTMLElement>) {
        if (event.pointerType !== 'mouse') return
        overMenu.current = true
        cancelClose()
    }

    function onMenuPointerLeave(event: ReactPointerEvent<HTMLElement>) {
        if (event.pointerType !== 'mouse') return
        overMenu.current = false
        overFrame.current = containsTarget(frame.current, event.relatedTarget)
        scheduleClose()
    }

    return { hoveredFrame: enabled ? hoveredFrame : null, showSelectionActions, clearHover, scheduleClose, onMenuPointerEnter, onMenuPointerLeave }
}
