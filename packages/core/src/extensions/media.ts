import { Node, encodeHtmlEntities } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import { readMediaUrl, tokenizeMedia, type MediaKind } from './media-markdown.ts'
import { readMediaWidth, type MediaWidth } from './media-width.ts'

export { readMediaUrl, type MediaKind } from './media-markdown.ts'

const minVideoResizeOverlayHeight = 144

type MediaResize = {
    pointerId: number
    node: ProseMirrorNode
    startX: number
    startY: number
    startWidth: number
    maxWidth: number
    aspectRatio: number
    direction: 1 | -1
}

function horizontalPadding(style: CSSStyleDeclaration): number {
    return (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
}

function createMediaExtension(kind: MediaKind) {
    const tagStart = new RegExp(`<${kind}(?=[\\s>])`, 'i')
    const playerAttributes = { controls: '', preload: 'metadata', ...(kind === 'video' ? { playsinline: '' } : {}) }

    function cssWidth(width: MediaWidth): string {
        return typeof width === 'number' ? `${width}px` : width
    }

    function widthStyle(width: MediaWidth | null): string | null {
        if (width === null) return null
        if (kind === 'audio') return `width: ${cssWidth(width)}; max-width: 100%`

        // Percentage video widths already fit the container. CSS also preserves the chosen width in exported HTML.
        return typeof width === 'string' ? `width: ${width}` : null
    }

    return Node.create({
        name: kind,
        group: 'inline',
        inline: true,
        atom: true,

        addAttributes() {
            // The tag rule resolves and validates src, including the first usable source child.
            return {
                src: { default: null, parseHTML: () => null },
                width: { default: null, parseHTML: (element) => readMediaWidth(element.getAttribute('width')) },
            }
        },

        parseHTML() {
            return [{
                tag: kind,
                getAttrs: (element) => {
                    const read = (child: Element) => readMediaUrl(child.getAttribute('src'))
                    const src = read(element) ?? Array.from(element.querySelectorAll(':scope > source'), read).find(Boolean)
                    return src ? { src } : false
                },
            }]
        },

        renderHTML({ node }) {
            const src = readMediaUrl(node.attrs.src)
            const width = readMediaWidth(node.attrs.width)
            const style = widthStyle(width)
            return [kind, {
                ...playerAttributes,
                ...(src ? { src } : {}),
                ...(width ? { width } : {}),
                ...(style ? { style } : {}),
            }]
        },

        markdownTokenizer: {
            name: kind,
            level: 'inline',
            start: (source) => source.search(tagStart),
            tokenize: (source) => tokenizeMedia(source, kind),
        },

        parseMarkdown(token, helpers) {
            return helpers.createNode(kind, { src: token.src, width: token.width })
        },

        renderMarkdown(node) {
            const src = readMediaUrl(node.attrs?.src)
            if (!src) return ''

            const address = encodeHtmlEntities(src).replaceAll('"', '&quot;')
            const attributes = kind === 'video' ? 'controls playsinline' : 'controls'
            const width = readMediaWidth(node.attrs?.width)
            const widthAttribute = width ? ` width="${width}"` : ''
            const style = widthStyle(width)
            const styleAttribute = style ? ` style="${style}"` : ''
            return `<${kind} src="${address}" ${attributes}${widthAttribute}${styleAttribute}></${kind}>`
        },

        addNodeView() {
            return ({ editor, getPos, node, view }) => {
                const { ownerDocument } = view.dom
                const browser = ownerDocument.defaultView
                const dom = ownerDocument.createElement('span')
                dom.dataset.node = kind
                dom.contentEditable = 'false'

                const label = kind === 'audio' ? '音频' : '视频'
                const player: HTMLMediaElement = ownerDocument.createElement(kind)
                for (const [name, value] of Object.entries(playerAttributes)) player.setAttribute(name, value)
                player.setAttribute('aria-label', `${label}播放器`)
                const src = readMediaUrl(node.attrs.src)
                if (src) player.setAttribute('src', src)
                let currentNode = node
                let resizing: MediaResize | null = null
                let videoSizeObserver: ResizeObserver | undefined

                if (kind === 'video') {
                    const video = player as HTMLVideoElement
                    const updateResizeOverlay = () => {
                        // Leave room below the centered handle for the native control bar.
                        const hasRoom = video.videoWidth > 0 &&
                            video.clientWidth * video.videoHeight / video.videoWidth >= minVideoResizeOverlayHeight
                        dom.toggleAttribute('data-media-resize-overlay', hasRoom)
                    }
                    video.addEventListener('resize', updateResizeOverlay)
                    if (browser?.ResizeObserver) {
                        videoSizeObserver = new browser.ResizeObserver(updateResizeOverlay)
                        videoSizeObserver.observe(video, { box: 'border-box' })
                    }
                }

                function updateWidth(value: unknown) {
                    const width = readMediaWidth(value)
                    dom.toggleAttribute('data-media-width', width !== null)
                    dom.toggleAttribute('data-media-relative-width', typeof width === 'string')
                    if (width) dom.style.setProperty('--md-editor-media-width', cssWidth(width))
                    else dom.style.removeProperty('--md-editor-media-width')
                }
                updateWidth(node.attrs.width)

                function selectMedia() {
                    if (!view.editable) return
                    const pos = getPos()
                    if (pos === undefined || view.state.doc.nodeAt(pos)?.type !== node.type) return

                    const { selection } = view.state
                    if (selection instanceof NodeSelection && selection.from === pos) return
                    editor.commands.setNodeSelection(pos)
                }

                dom.addEventListener('click', (event) => {
                    if (!view.editable || event.target !== dom || event.button !== 0) return
                    view.focus()
                    selectMedia()
                })

                // Native controls can consume clicks. Audio can still receive focus,
                // and a tap on the video surface can reach the host as a pointer event.
                player.addEventListener('focusin', selectMedia)
                player.addEventListener('pointerup', (event) => {
                    if (!view.editable || !event.isPrimary || event.button !== 0) return

                    // Keep focus on the player so keyboard playback controls keep working.
                    if (view.root.activeElement !== player) player.focus({ preventScroll: true })
                    selectMedia()
                })
                dom.append(player)

                const resizeHandle = ownerDocument.createElement('span')

                function finishResize(): MediaResize | null {
                    const drag = resizing
                    if (!drag) return null

                    resizing = null
                    dom.removeAttribute('data-media-resizing')
                    browser?.removeEventListener('blur', cancelResize)
                    if (resizeHandle.hasPointerCapture(drag.pointerId)) resizeHandle.releasePointerCapture(drag.pointerId)
                    return drag
                }

                function cancelResize() {
                    if (finishResize()) updateWidth(currentNode.attrs.width)
                }

                function widthAtPointer(drag: MediaResize, event: PointerEvent): number {
                    const horizontal = (event.clientX - drag.startX) * drag.direction
                    const vertical = (event.clientY - drag.startY) * drag.aspectRatio
                    const delta = Math.abs(horizontal) >= Math.abs(vertical) ? horizontal : vertical
                    const width = Math.round(drag.startWidth + delta)
                    return Math.max(1, Math.min(width, drag.maxWidth))
                }

                resizeHandle.setAttribute('data-media-resize-handle', '')
                resizeHandle.setAttribute('aria-hidden', 'true')
                dom.append(resizeHandle)

                resizeHandle.addEventListener('pointerdown', (event) => {
                    if (!view.editable || resizing || !event.isPrimary || event.button !== 0 || !browser || !dom.parentElement) return
                    const pos = getPos()
                    if (pos === undefined || view.state.doc.nodeAt(pos) !== currentNode) return

                    const { width: startWidth, height: startHeight } = player.getBoundingClientRect()
                    if (startWidth < 1 || startHeight <= 0) return

                    const parentStyle = browser.getComputedStyle(dom.parentElement)
                    const frameStyle = browser.getComputedStyle(dom)
                    const availableWidth = dom.parentElement.clientWidth - horizontalPadding(parentStyle) - horizontalPadding(frameStyle)
                    const maxWidth = Math.max(Math.round(startWidth), Math.floor(availableWidth))
                    try {
                        resizeHandle.setPointerCapture(event.pointerId)
                    } catch {
                        return
                    }

                    event.preventDefault()
                    resizing = {
                        pointerId: event.pointerId,
                        node: currentNode,
                        startX: event.clientX,
                        startY: event.clientY,
                        startWidth,
                        maxWidth,
                        // Only video converts vertical pointer movement to a width change.
                        aspectRatio: kind === 'video' ? startWidth / startHeight : 0,
                        direction: frameStyle.direction === 'rtl' ? -1 : 1,
                    }
                    dom.setAttribute('data-media-resizing', '')
                    browser.addEventListener('blur', cancelResize)
                })

                resizeHandle.addEventListener('pointermove', (event) => {
                    if (resizing?.pointerId !== event.pointerId) return
                    if (!view.editable) {
                        cancelResize()
                        return
                    }
                    const width = widthAtPointer(resizing, event)
                    updateWidth(width === Math.round(resizing.startWidth) ? resizing.node.attrs.width : width)
                })

                resizeHandle.addEventListener('pointerup', (event) => {
                    const drag = resizing
                    if (drag?.pointerId !== event.pointerId) return
                    finishResize()
                    const pos = getPos()
                    const startWidth = Math.round(drag.startWidth)
                    const width = widthAtPointer(drag, event)
                    if (!view.editable || pos === undefined || view.state.doc.nodeAt(pos) !== drag.node || width === startWidth) {
                        updateWidth(currentNode.attrs.width)
                        return
                    }

                    updateWidth(width)
                    const renderedWidth = Math.round(player.getBoundingClientRect().width)
                    if (renderedWidth < 1 || renderedWidth === startWidth || renderedWidth === currentNode.attrs.width) {
                        updateWidth(currentNode.attrs.width)
                        return
                    }

                    // Pointer movement is a preview. Commit the final width as one undoable edit.
                    view.dispatch(closeHistory(view.state.tr).setNodeAttribute(pos, 'width', renderedWidth))
                })

                const cancelPointer = (event: PointerEvent) => {
                    if (resizing?.pointerId === event.pointerId) cancelResize()
                }
                resizeHandle.addEventListener('pointercancel', cancelPointer)
                resizeHandle.addEventListener('lostpointercapture', cancelPointer)

                return {
                    dom,
                    update(nextNode) {
                        if (nextNode.type !== node.type || nextNode.attrs.src !== node.attrs.src) return false
                        // Preserve playback and native control focus when only the width changes.
                        if (nextNode !== currentNode) {
                            finishResize()
                            currentNode = nextNode
                            updateWidth(nextNode.attrs.width)
                        }
                        return true
                    },
                    // Keep the selection outline without making the player draggable.
                    selectNode: () => dom.classList.add('ProseMirror-selectednode'),
                    deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
                    stopEvent: ({ target }) => target === player || target === resizeHandle,
                    ignoreMutation: () => true,
                    destroy() {
                        finishResize()
                        videoSizeObserver?.disconnect()
                        player.pause()
                    },
                }
            }
        },
    })
}

export const mediaExtensions = [createMediaExtension('audio'), createMediaExtension('video')]
