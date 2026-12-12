import { Extension, fromString, mergeAttributes, type Attributes, type Editor, type JSONContent } from '@tiptap/react'
import type { ResolvedPos } from '@tiptap/pm/model'
import { VizelImage } from '@vizel/core'
import { tokenizeSizedImage } from './image-markdown.ts'
import { readMediaWidth, type RelativeWidth } from './media-width.ts'

type ImageAttributes = { src: string; alt: string }

export function readImageUrl(value: unknown, baseUrl: string): string | null {
    const src = typeof value === 'string' ? value.trim() : ''
    if (!src || /[\u0000-\u001f\u007f]/.test(src)) return null

    try {
        const { protocol } = new URL(src, baseUrl)
        return protocol === 'http:' || protocol === 'https:' ? src : null
    } catch {
        return null
    }
}

export function imageInsertionRange($position: ResolvedPos, fromBlockMenu = false, originalRemoved = false): { from: number; to: number } {
    if (!$position.parent.type.spec.code) return { from: $position.pos, to: $position.pos }

    // A blank code block can become an image paragraph. Other code blocks keep their text.
    const after = $position.after()
    const replaceBlock = fromBlockMenu && !originalRemoved && $position.parent.childCount === 0
    return { from: replaceBlock ? $position.before() : after, to: after }
}

export function insertImages(
    editor: Editor,
    position: number,
    images: ImageAttributes[],
    { fromBlockMenu = false, originalRemoved = false } = {},
): boolean {
    const $position = editor.state.doc.resolve(position)
    const { parent } = $position
    const imageNodes: JSONContent[] = images.map((attrs) => ({ type: 'image', attrs }))
    const paragraph: JSONContent = { type: 'paragraph', content: imageNodes }
    const insertAt = imageInsertionRange($position, fromBlockMenu, originalRemoved)
    let content: JSONContent | JSONContent[] = imageNodes

    if (parent.type.spec.code) {
        content = paragraph
    } else if (!parent.inlineContent) {
        // At a list boundary, wrap the paragraph in a sibling list item.
        const wrapping = fromBlockMenu
            ? parent.contentMatchAt($position.index()).findWrapping(editor.schema.nodes.paragraph)
            : null
        content = wrapping?.reduceRight<JSONContent>((child, type) => ({ type: type.name, content: [child] }), paragraph) ?? paragraph
    }

    return editor.commands.insertContentAt(insertAt, content, { updateSelection: false })
}

function escapeImageAttribute(value: string): string {
    return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function relativeImageStyle(width: RelativeWidth): string {
    return `width: ${width}`
}

// Marked treats a standalone HTML image tag as a block even though images are inline in the editor.
const ImageParagraph = Extension.create({
    name: 'imageParagraph',
    markdownTokenizer: {
        name: 'imageParagraph',
        level: 'block',
        // A standalone HTML image cannot interrupt a paragraph that is already open.
        start: () => -1,
        tokenize(source) {
            const content = source.replace(/^ {0,3}/, '')
            const image = tokenizeSizedImage(content)
            if (!image) return

            const ending = /^[\t ]*(?=\n\n|\n?$)/.exec(content.slice(image.raw.length))
            if (!ending) return

            const raw = source.slice(0, source.length - content.length + image.raw.length + ending[0].length)
            return { type: 'paragraph', raw, text: image.raw, tokens: [image] }
        },
    },
})

const MarkdownImage = VizelImage.extend({
    addExtensions() {
        return [...(this.parent?.() ?? []), ImageParagraph]
    },
    addAttributes() {
        const attributes: Attributes = this.parent?.() ?? {}
        return {
            ...attributes,
            width: {
                default: null,
                parseHTML: (element) => readMediaWidth(element.getAttribute('width')),
                renderHTML: ({ width }) => {
                    const validWidth = readMediaWidth(width)
                    return validWidth ? { width: validWidth } : {}
                },
            },
            height: {
                ...attributes.height,
                parseHTML: (element) => typeof readMediaWidth(element.getAttribute('width')) === 'string'
                    ? null : fromString(element.getAttribute('height')),
                renderHTML: ({ width, height }) => typeof readMediaWidth(width) === 'string' ? {} : { height },
            },
        }
    },
    renderHTML({ node, HTMLAttributes }) {
        const width = readMediaWidth(node.attrs.width)
        const style = typeof width === 'string' ? { style: relativeImageStyle(width) } : {}
        return ['img', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, style)]
    },
    markdownTokenizer: {
        name: 'image',
        level: 'inline',
        start: (source) => source.search(/<img(?=\s)/i),
        tokenize: tokenizeSizedImage,
    },
    parseMarkdown(token, helpers) {
        return helpers.createNode('image', {
            src: token.href,
            title: token.title,
            alt: token.text,
            width: token.width,
            height: token.height,
        })
    },
    renderMarkdown(node) {
        const src = node.attrs?.src ?? ''
        const alt = (node.attrs?.alt ?? '').replace(/[\r\n]+/g, ' ')
        const title = node.attrs?.title ?? ''
        const width = readMediaWidth(node.attrs?.width)
        // Markdown image syntax has no size field, so sized images use HTML.
        if (width) {
            const titleAttribute = title ? ` title="${escapeImageAttribute(title)}"` : ''
            const styleAttribute = typeof width === 'string' ? ` style="${relativeImageStyle(width)}"` : ''
            return `<img src="${escapeImageAttribute(src)}" alt="${escapeImageAttribute(alt)}" width="${width}"${styleAttribute}${titleAttribute} />`
        }

        const label = alt.replace(/[\\[\]]/g, '\\$&')
        const url = /[\s\\()<>]/.test(src) ? `<${src.replace(/[\\<>]/g, '\\$&')}>` : src
        const titleAttribute = title ? ` "${title.replace(/[\\"]/g, '\\$&')}"` : ''
        return `![${label}](${url}${titleAttribute})`
    },
    addNodeView() {
        const createNodeView = this.parent?.()
        if (!createNodeView) return null

        return (props) => {
            const nodeView = createNodeView(props)
            const container = nodeView.dom instanceof HTMLElement ? nodeView.dom : null
            const image = container?.querySelector('img')

            if (container && image) {
                const width = readMediaWidth(props.node.attrs.width)
                if (typeof width === 'string') {
                    container.setAttribute('data-image-relative-width', '')
                    container.style.setProperty('--md-editor-image-width', width)
                    image.style.removeProperty('width')
                    image.style.removeProperty('height')
                    const prepareResize = (event: Event) => {
                        if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute('data-resize-handle')) return
                        // Keep the starting dimensions when the handle switches the frame to pixel sizing.
                        image.style.width = `${image.offsetWidth}px`
                    }
                    container.addEventListener('mousedown', prepareResize, { capture: true })
                    container.addEventListener('touchstart', prepareResize, { capture: true })
                }

                const isPlainClick = (event: MouseEvent) => event.button === 0 &&
                    !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
                let tapX: number | undefined

                container.addEventListener('pointerdown', (event) => {
                    // A touch click can snap onto the image even when the pointer lands in the padding.
                    const touch = event.pointerType === 'touch' || event.pointerType === 'pen'
                    const hit = touch && props.view.root.elementFromPoint(event.clientX, event.clientY)
                    tapX = hit === container ? event.clientX : undefined
                })
                container.addEventListener('pointercancel', () => { tapX = undefined })
                container.addEventListener('mousedown', (event) => {
                    // ProseMirror would select the image node when the padding is clicked.
                    if (props.view.editable && event.target === container && isPlainClick(event)) event.preventDefault()
                })
                container.addEventListener('click', (event) => {
                    const clickedX = tapX ?? event.clientX
                    const placeCaret = isPlainClick(event) && (event.target === container || tapX !== undefined)
                    tapX = undefined
                    if (!props.view.editable) return

                    if (!placeCaret) {
                        // ProseMirror's mouse selection handler skips events generated by a recent touch.
                        if (event.target !== image) return
                        const pointerType = 'pointerType' in event ? event.pointerType : ''
                        const touch = pointerType === 'touch' || pointerType === 'pen' ||
                            (!pointerType && container.ownerDocument.defaultView?.matchMedia('(pointer: coarse)').matches)
                        if (!touch) return
                    }

                    const position = props.getPos()
                    if (position === undefined) return

                    event.preventDefault()
                    if (!props.view.hasFocus()) props.view.focus()

                    if (placeCaret) {
                        const clickedLeft = clickedX < image.getBoundingClientRect().left
                        const rtl = container.ownerDocument.defaultView?.getComputedStyle(container).direction === 'rtl'
                        const beforeImage = rtl ? !clickedLeft : clickedLeft
                        props.editor.commands.setTextSelection(beforeImage ? position : position + props.node.nodeSize)
                    } else {
                        props.editor.commands.setNodeSelection(position)
                    }
                })
            }

            const update = nodeView.update?.bind(nodeView)
            nodeView.update = (node, decorations, innerDecorations) => {
                // Tiptap reads the stored size when its view mounts. Rebuild after undo or source edits.
                if (node.attrs.width !== props.node.attrs.width || node.attrs.height !== props.node.attrs.height) return false
                return update?.(node, decorations, innerDecorations) ?? true
            }
            return nodeView
        }
    },
}).configure({
    inline: true,
    // External image hosts can reject requests that include the editor's origin.
    HTMLAttributes: { referrerpolicy: 'same-origin' },
    resize: { enabled: true, directions: ['bottom-right'], alwaysPreserveAspectRatio: true },
})

export default MarkdownImage
