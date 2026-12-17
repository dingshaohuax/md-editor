import type { Editor } from '@tiptap/react'
import { useEffect, useRef } from 'react'
import { getOutline, type EditorOutlineItem } from '../extensions/editor-outline.ts'
import { anchorNavigationEvent, getEditorScrollTarget, getScrollTop, getScrollViewport, resolveEditorScrollTarget, revealTabEvent, tabChangeEvent, type EditorScrollMode } from '../scroll-target.ts'

const anchorOffset = 16

function getHeading(editor: Editor, { id }: EditorOutlineItem): HTMLElement | null {
    const heading = editor.view.dom.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
    return heading?.dataset.tocId === id ? heading : null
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
        const anchor = getOutline(editor.state).find((item) => item.id === id)
        const heading = anchor && getHeading(editor, anchor)
        if (!heading) return false
        if (heading.closest('.md-editor-tab[hidden]')) {
            heading.dispatchEvent(new browser.CustomEvent(revealTabEvent, { bubbles: true }))
        }

        const viewport = getScrollViewport(target)
        top = getScrollTop(target) + heading.getBoundingClientRect().top - viewport.top - viewport.paddingTop - anchorOffset
    }

    target.scrollTo({ top, behavior: 'instant' })
    container.dispatchEvent(new browser.CustomEvent(anchorNavigationEvent, { detail: id }))
    return true
}

function visibleAnchors(container: HTMLElement, anchors: EditorOutlineItem[]) {
    if (!anchors.length || !container.querySelector('.md-editor-tab[hidden]')) return anchors
    const hidden = new Set(Array.from(container.querySelectorAll('.md-editor-tab[hidden] [data-toc-id]'), heading => heading.id))
    return hidden.size ? anchors.filter(anchor => !hidden.has(anchor.id)) : anchors
}

function getActiveAnchor(editor: Editor, target: HTMLElement | Window, anchors: EditorOutlineItem[], selectedId?: string): string | null {
    if (!anchors.length) return null

    const viewport = getScrollViewport(target)
    const viewportTop = viewport.top + viewport.paddingTop
    const firstId = anchors[0].id
    const selected = selectedId && anchors.find(({ id }) => id === selectedId)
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

    // Find the last heading above the activation line without measuring every preceding heading.
    let start = 0
    let end = anchors.length
    while (start + 1 < end) {
        const middle = Math.floor((start + end) / 2)
        const heading = getHeading(editor, anchors[middle])
        if (heading && heading.getBoundingClientRect().top <= viewportTop + anchorOffset + 1) start = middle
        else end = middle
    }
    return anchors[start].id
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
        let outline: EditorOutlineItem[] | undefined
        let anchors: EditorOutlineItem[] = []
        let selected: { id: string; scrollTop: number } | undefined

        const schedule = () => {
            if (frame !== undefined) return

            frame = browser.requestAnimationFrame(() => {
                frame = undefined
                if (editor.isDestroyed || !editor.isInitialized) return

                const next = getOutline(editor.state)
                if (outline !== next) {
                    outline = next
                    anchors = visibleAnchors(container, next)
                }
                const id = getActiveAnchor(editor, target, anchors, selected?.id)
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

        const handleTabChange = () => {
            outline = undefined
            schedule()
        }

        const handleTransaction: Editor['options']['onTransaction'] = ({ transaction, appendedTransactions }) => {
            if (transaction.docChanged || appendedTransactions.some(tr => tr.docChanged)) schedule()
        }

        target.addEventListener('scroll', handleScroll, { passive: true })
        if (target === browser) browser.addEventListener('resize', schedule)
        container.addEventListener(anchorNavigationEvent, handleNavigation)
        container.addEventListener(tabChangeEvent, handleTabChange)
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
            container.removeEventListener(tabChangeEvent, handleTabChange)
            target.removeEventListener('scroll', handleScroll)
            if (target === browser) browser.removeEventListener('resize', schedule)
        }
    }, [editor, enabled, mode])
}
