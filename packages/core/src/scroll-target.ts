import type { Editor } from '@tiptap/react'

export type EditorScrollMode = 'editor' | 'page'
export const anchorNavigationEvent = 'md-editor:anchor-navigation'
export const revealTabEvent = 'md-editor:reveal-tab'
export const tabChangeEvent = 'md-editor:tab-change'

export function resolveEditorScrollTarget(element: HTMLElement, mode: EditorScrollMode): HTMLElement | Window | null {
    return mode === 'page' ? element.ownerDocument.defaultView : element
}

/** Returns the scroll target for a mounted editor. */
export function getEditorScrollTarget(editor: Editor): HTMLElement | Window | null {
    if (editor.isDestroyed) return null

    const element = editor.view.dom
    return resolveEditorScrollTarget(element, element.dataset.mdEditorScrollMode === 'page' ? 'page' : 'editor')
}

export function getScrollTop(target: HTMLElement | Window): number {
    return 'scrollY' in target ? target.scrollY : target.scrollTop
}

/** Let the browser reveal the caret, then undo its scroll when the keyboard closes. */
export function installKeyboardScrollRestore(element: HTMLElement): (() => void) | undefined {
    const browser = element.ownerDocument.defaultView
    if (!browser?.matchMedia('(hover: none) and (pointer: coarse)').matches) return

    const viewport = browser.visualViewport
    const height = () => Math.min(browser.innerHeight, viewport?.height ?? browser.innerHeight)
    const controller = new AbortController()
    const { signal } = controller
    let before: { width: number; height: number; page: number; editor: number; open: boolean } | undefined

    const cancel = () => { before = undefined }
    const remember = (event: Event) => {
        if (!element.isContentEditable || before?.open || (before && event.type === 'focus')) return
        before = { width: browser.innerWidth, height: height(), page: browser.scrollY, editor: element.scrollTop, open: false }
    }

    const resize = () => {
        if (!before) return
        if (browser.innerWidth !== before.width || (viewport && viewport.scale !== 1)) return cancel()

        // Ignore the browser toolbar and intermediate frames of the keyboard animation.
        if (before.height - height() > 100) {
            if (!before.open && !element.matches(':focus')) return cancel()
            before.open = true
            return
        }
        if (!before.open) return

        // Android's back button can close the keyboard without blurring the editor.
        const { page, editor } = before
        cancel()
        // Finish before a newly focused dialog or block menu locks scrolling.
        const smooth = element.matches(':focus') && !browser.matchMedia('(prefers-reduced-motion: reduce)').matches
        const behavior = smooth ? 'smooth' : 'instant'
        if (browser.scrollY > page) browser.scrollTo({ top: page, behavior })
        if (element.scrollTop > editor) element.scrollTo({ top: editor, behavior })
    }

    element.addEventListener('pointerdown', remember, { signal })
    element.addEventListener('focus', remember, { signal })
    element.addEventListener(anchorNavigationEvent, cancel, { signal })
    browser.addEventListener('touchmove', cancel, { signal, passive: true })
    browser.addEventListener('wheel', cancel, { signal, passive: true })
    browser.addEventListener('resize', resize, { signal })
    viewport?.addEventListener('resize', resize, { signal })
    return () => controller.abort()
}

interface ScrollViewport {
    top: number
    height: number
    maxScrollTop: number
    paddingTop: number
}

export function getScrollViewport(target: HTMLElement | Window): ScrollViewport {
    if ('scrollY' in target) {
        const root = target.document.documentElement
        const scrollingElement = target.document.scrollingElement ?? root
        const height = root.clientHeight || target.innerHeight
        const value = target.getComputedStyle(root).scrollPaddingTop
        const padding = Number.parseFloat(value) || 0

        return {
            top: 0,
            height,
            maxScrollTop: scrollingElement.scrollHeight - height,
            paddingTop: value.endsWith('%') ? padding * height / 100 : padding,
        }
    }

    return {
        top: target.getBoundingClientRect().top + target.clientTop,
        height: target.clientHeight,
        maxScrollTop: target.scrollHeight - target.clientHeight,
        paddingTop: 0,
    }
}
