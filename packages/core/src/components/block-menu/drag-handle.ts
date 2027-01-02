import { defaultComputePositionConfig, defaultRules, DragHandlePlugin, normalizeNestedOptions, type DragHandleOptions, type DragHandlePluginProps } from '@tiptap/extension-drag-handle'
import { cellAround } from '@tiptap/pm/tables'
import type { Editor } from '@tiptap/react'
import { createVizelDragHandleExtension, VIZEL_BLOCK_MENU_EVENT, type VizelBlockMenuOpenDetail, type VizelLocale } from '@vizel/core'
import { getEditableNodeAt } from '../../extensions/block-insert.ts'
import { isCustomBlockType } from '../../extensions/custom-block/registry.ts'
import { customBlockTouch } from '../../extensions/custom-block/touch.ts'
import { standaloneMediaRange } from '../../extensions/media-caret.ts'
import { firstRowHandleOffset, isInContainerGutter } from './handle-position.ts'
import { createBlockMenuPlugin } from './plugin.ts'

type BlockDragHandleOptions = Omit<DragHandleOptions, 'onNodeChange'> & Pick<DragHandlePluginProps, 'onNodeChange'>
export type BlockMenuOpenDetail = VizelBlockMenuOpenDetail & { anchor?: HTMLButtonElement; touch?: boolean }

export const wholeTableMenuLabel = '整表'

function createBlockMenuButton(ownerDocument: Document, label: string, className: string): HTMLButtonElement {
    const button = ownerDocument.createElement('button')
    button.type = 'button'
    button.contentEditable = 'false'
    button.className = `vizel-drag-handle ${className}`
    button.setAttribute('aria-label', label)
    button.setAttribute('aria-haspopup', 'menu')
    const grip = ownerDocument.createElement('span')
    grip.className = 'vizel-drag-handle-grip'
    grip.setAttribute('aria-hidden', 'true')
    button.append(grip)
    return button
}

export function createDragHandle(locale: VizelLocale): ReturnType<typeof createVizelDragHandleExtension> {
    const dragHandle = createVizelDragHandleExtension({ locale })
    let handle: HTMLButtonElement | undefined
    let targetsCell = false
    let pointerX = Infinity
    let targetBlock: Element | null = null
    let mediaAnchor: Element | null = null
    let currentTarget: Parameters<NonNullable<DragHandlePluginProps['onNodeChange']>>[0] | null = null

    return dragHandle.extend({
        addProseMirrorPlugins() {
            const options = this.options as BlockDragHandleOptions
            const element = options.render() as HTMLButtonElement
            const controller = DragHandlePlugin({
                editor: this.editor,
                element,
                onNodeChange: options.onNodeChange,
                onElementDragStart: options.onElementDragStart,
                onElementDragEnd: options.onElementDragEnd,
                computePositionConfig: { ...defaultComputePositionConfig, ...options.computePositionConfig },
                getReferencedVirtualElement: options.getReferencedVirtualElement,
                nestedOptions: normalizeNestedOptions(options.nested),
                dragImageProperties: options.dragImageProperties,
            })

            return [
                createBlockMenuPlugin(element, controller, x => { pointerX = x }),
                controller.plugin,
                ...(this.editor.schema.nodes.customBlock ? [customBlockTouch(element, () => currentTarget)] : []),
            ]
        },
    }).configure({
        render() {
            const element = createBlockMenuButton(document, locale.dragHandle.ariaLabel, 'md-editor-block-handle')
            element.setAttribute('data-vizel-drag-handle', '')
            handle = element
            element.addEventListener('dragstart', (event) => {
                if (!targetsCell && !element.hasAttribute('data-md-editor-touch')) return
                event.preventDefault()
                event.stopImmediatePropagation()
            }, { capture: true })
            element.addEventListener('click', () => {
                if (!currentTarget?.node) return
                const { editor, node, pos } = currentTarget
                if (getEditableNodeAt(editor, pos) !== node) return
                const detail: BlockMenuOpenDetail = {
                    editor, node, pos, handleRect: element.getBoundingClientRect(), anchor: element,
                    touch: element.hasAttribute('data-md-editor-touch'),
                }
                element.ownerDocument.dispatchEvent(new CustomEvent(VIZEL_BLOCK_MENU_EVENT, { detail }))
            })
            return element
        },
        computePositionConfig: {
            ...dragHandle.options.computePositionConfig,
            middleware: [{
                name: 'alignFirstRow',
                fn: ({ rects }) => {
                    if (targetsCell) return {}
                    const offset = targetBlock && !mediaAnchor && !handle?.hasAttribute('data-md-editor-touch')
                        ? firstRowHandleOffset(targetBlock, rects.floating.height) : 0
                    return { y: rects.reference.y + offset }
                },
            }],
        },
        onNodeChange(change) {
            currentTarget = change
            const role = change.node?.type.spec.tableRole
            const name = change.node?.type.name
            handle?.toggleAttribute('data-md-editor-custom-target', isCustomBlockType(name))
            targetsCell = role === 'cell' || role === 'header_cell'
            if (role === 'table' || targetsCell) handle?.setAttribute('data-md-editor-table-target', targetsCell ? 'cell' : 'table')
            else handle?.removeAttribute('data-md-editor-table-target')
            dragHandle.options.onNodeChange?.(change)

            const target = change.node ? change.editor.view.nodeDOM(change.pos) : null
            targetBlock = target?.nodeType === 1 ? target as Element : null
            // 单独成段的媒体按可见边缘定位，菜单和拖动仍操作整个段落。
            mediaAnchor = targetBlock && change.node && standaloneMediaRange(change.node, change.pos)
                ? targetBlock.querySelector('[data-resize-wrapper], audio, video, .md-editor-attachment-card') : null
            const listItem = name === 'listItem' || name === 'taskItem'
            handle?.classList.toggle('is-visible', !!change.node)
            handle?.classList.toggle('is-list-target', listItem || name === 'bulletList' || name === 'orderedList' || name === 'taskList')
            handle?.classList.toggle('is-marker-list-target', listItem)
        },
        getReferencedVirtualElement() {
            const button = handle
            if (!button?.hasAttribute('data-md-editor-touch')) return mediaAnchor
            const block = mediaAnchor ?? targetBlock
            const editorDom = currentTarget?.editor.view.dom
            if (!block || !editorDom) return null

            const centerOnCell = targetsCell
            return {
                contextElement: block,
                getBoundingClientRect() {
                    const rect = block.getBoundingClientRect()
                    const viewport = block.ownerDocument.defaultView?.visualViewport
                    const editorRect = editorDom.getBoundingClientRect()
                    const top = Math.max(editorRect.top, viewport?.offsetTop ?? 0)
                    const bottom = Math.min(editorRect.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? block.ownerDocument.documentElement.clientHeight))
                    button.toggleAttribute('data-md-editor-handle-offscreen', rect.bottom <= top || rect.top >= bottom)
                    const height = button.offsetHeight
                    const offset = centerOnCell ? (rect.height - height) / 2 : 0
                    const y = Math.max(top, Math.min(rect.top + offset, bottom - height))
                    return new DOMRect(rect.left, y - offset, 0, rect.height)
                },
            }
        },
        nested: {
            edgeDetection: 'none',
            defaultRules: false,
            rules: [
                ...defaultRules.filter(({ id }) => id !== 'tableStructure'),
                {
                    id: 'containerGutter',
                    evaluate: context => isInContainerGutter(context, pointerX) ? 1000 : 0,
                },
                {
                    id: 'tabPanel',
                    // A panel belongs to its tabs block. Its content can still be moved independently.
                    evaluate: ({ node }) => node.type.name === 'tab' ? 1000 : 0,
                },
                {
                    id: 'blockGap',
                    evaluate: ({ $pos }) => {
                        // Keep the current handle while crossing the gap between nested blocks.
                        if (!$pos.depth || $pos.parent.type.spec.tableRole) return 0
                        return $pos.nodeBefore?.isBlock && $pos.nodeAfter?.isBlock ? 1000 : 0
                    },
                },
                {
                    id: 'tableStructure',
                    evaluate: ({ node, pos, $pos }) => {
                        const cell = cellAround($pos)
                        // Use the cell edge for both its content and padding.
                        return node.type.spec.tableRole === 'row' || (cell && pos > cell.pos) ? 1000 : 0
                    },
                },
            ],
        },
    } satisfies Partial<BlockDragHandleOptions>)
}

export function createTableBlockMenuHandle(editor: Editor, ownerDocument: Document, getPos: () => number | undefined): HTMLButtonElement {
    const handle = createBlockMenuButton(ownerDocument, wholeTableMenuLabel, 'is-visible md-editor-table-menu-handle')
    handle.title = wholeTableMenuLabel

    handle.addEventListener('click', () => {
        const pos = getPos()
        if (pos === undefined) return
        const node = getEditableNodeAt(editor, pos)
        if (node?.type.spec.tableRole !== 'table') return
        const detail: BlockMenuOpenDetail = { editor, pos, node, handleRect: handle.getBoundingClientRect(), anchor: handle }
        ownerDocument.dispatchEvent(new CustomEvent(VIZEL_BLOCK_MENU_EVENT, { detail }))
    })
    return handle
}
