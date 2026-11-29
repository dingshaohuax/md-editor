import type { Editor } from '@tiptap/react'

export type EditorScrollMode = 'editor' | 'page'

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
