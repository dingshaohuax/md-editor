import type { TableOfContentDataItem } from '@tiptap/extension-table-of-contents'
import type { Editor } from '@tiptap/react'
import { useEffect, useRef } from 'react'
import { getEditorScrollTarget, getScrollTop, getScrollViewport, resolveEditorScrollTarget, type EditorScrollMode } from '../scroll-target'

const anchorOffset = 16
const anchorNavigationEvent = 'md-editor:anchor-navigation'

function getAnchors(editor: Editor): TableOfContentDataItem[] {
    return (editor.storage.tableOfContents?.content ?? []).filter(({ id, textContent }) => id && textContent.trim())
}

function getHeading(editor: Editor, { id, pos }: TableOfContentDataItem): HTMLElement | null {
    const node = editor.view.nodeDOM(pos)
    const elementType = node?.ownerDocument?.defaultView?.HTMLElement
    return elementType && node instanceof elementType && node.dataset.tocId === id ? node : null
}

/** Scrolls to an outline anchor, or to the top for null, keeping the current focus. */
export function scrollToAnchor(editor: Editor, id: string | null): boolean {
    const target = getEditorScrollTarget(editor)
    if (!target) return false

    const container = editor.view.dom
    const browser = container.ownerDocument.defaultView
    if (!browser) return false

    let top = 0
    if (id !== null) {
        const anchor = getAnchors(editor).find((item) => item.id === id)
        const heading = anchor && getHeading(editor, anchor)
        if (!heading) return false

        const viewport = getScrollViewport(target)
        top = getScrollTop(target) + heading.getBoundingClientRect().top - viewport.top - viewport.paddingTop - anchorOffset
    }

    target.scrollTo({ top, behavior: 'instant' })
    container.dispatchEvent(new browser.CustomEvent(anchorNavigationEvent, { detail: id }))
    return true
}

function getActiveAnchor(editor: Editor, target: HTMLElement | Window, selectedId?: string): string | null {
    const anchors = getAnchors(editor)
    if (!anchors.length) return null

    const viewport = getScrollViewport(target)
    const viewportTop = viewport.top + viewport.paddingTop
    const firstId = anchors[0].id
    const selected = anchors.find(({ id }) => id === selectedId)
    const selectedBounds = selected && getHeading(editor, selected)?.getBoundingClientRect()
    if (selected && selectedBounds && selectedBounds.bottom > viewportTop &&
        selectedBounds.top < viewport.top + viewport.height) {
        return selected.id
    }

    if (viewport.maxScrollTop <= 1) return firstId
    const scrollTop = getScrollTop(target)
    if (scrollTop > 0 && viewport.maxScrollTop - scrollTop <= 1) {
        return anchors[anchors.length - 1].id
    }

    let activeId = firstId
    for (const anchor of anchors) {
        const heading = getHeading(editor, anchor)
        if (!heading) continue
        if (heading.getBoundingClientRect().top > viewportTop + anchorOffset + 1) break
        activeId = anchor.id
    }
    return activeId
}

export function useActiveAnchor(
    editor: Editor | null,
    mode: EditorScrollMode,
    onActiveAnchorChange?: (id: string | null) => void,
): void {
    const callback = useRef(onActiveAnchorChange)
    const enabled = onActiveAnchorChange !== undefined

    useEffect(() => {
        callback.current = onActiveAnchorChange
    }, [onActiveAnchorChange])

    useEffect(() => {
        if (!enabled || !editor || editor.isDestroyed) return

        const container = editor.view.dom
        const browser = container.ownerDocument.defaultView
        const target = resolveEditorScrollTarget(container, mode)
        if (!browser || !target) return

        let frame: number | undefined
        let activeId: string | null | undefined
        let selected: { id: string; scrollTop: number } | undefined

        const schedule = () => {
            if (frame !== undefined) return

            frame = browser.requestAnimationFrame(() => {
                frame = undefined
                if (editor.isDestroyed || !editor.isInitialized) return

                const id = getActiveAnchor(editor, target, selected?.id)
                if (id === activeId) return
                activeId = id
                callback.current?.(id)
            })
        }

        const handleScroll = () => {
            if (selected?.scrollTop !== getScrollTop(target)) selected = undefined
            schedule()
        }

        const handleNavigation = (event: Event) => {
            const { detail: id } = event as CustomEvent<string | null>
            // Near the bottom, different headings may land at the same scroll position.
            selected = id === null ? undefined : { id, scrollTop: getScrollTop(target) }
            schedule()
        }

        const handleTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
            if (transaction.docChanged) schedule()
        }

        target.addEventListener('scroll', handleScroll, { passive: true })
        if (target === browser) browser.addEventListener('resize', schedule)
        container.addEventListener(anchorNavigationEvent, handleNavigation)
        editor.on('create', schedule)
        editor.on('transaction', handleTransaction)
        const resizeObserver = browser.ResizeObserver ? new browser.ResizeObserver(schedule) : undefined
        resizeObserver?.observe(container)
        schedule()

        return () => {
            if (frame !== undefined) browser.cancelAnimationFrame(frame)
            resizeObserver?.disconnect()
            editor.off('create', schedule)
            editor.off('transaction', handleTransaction)
            container.removeEventListener(anchorNavigationEvent, handleNavigation)
            target.removeEventListener('scroll', handleScroll)
            if (target === browser) browser.removeEventListener('resize', schedule)
        }
    }, [editor, enabled, mode])
}
