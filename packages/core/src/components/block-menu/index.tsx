import { Drawer } from '@base-ui/react/drawer'
import { Menu } from '@base-ui/react/menu'
import { defaultComputePositionConfig, defaultRules, DragHandlePlugin, normalizeNestedOptions, type DragHandleOptions, type DragHandlePluginProps } from '@tiptap/extension-drag-handle'
import { NodeSelection, Plugin, PluginKey, Selection } from '@tiptap/pm/state'
import { TableMap, cellAround, rowIsHeader, type TableRect } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Editor, JSONContent, Range } from '@tiptap/react'
import {
    buildVizelBlockMenuSpec,
    createVizelBlockMenuActions,
    createVizelBlockMenuTriggerController,
    createVizelDragHandleExtension,
    createVizelLocale,
    createVizelNodeTypes,
    renderVizelIcon,
    VIZEL_BLOCK_MENU_EVENT,
    type VizelBlockMenuOpenDetail,
    type VizelNodeTypeOption,
} from '@vizel/core'
import { VizelIcon, useVizelIconContext, type VizelIconProps } from '@vizel/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactElement, type ReactNode, type RefObject } from 'react'
import type { IconType } from 'react-icons'
import {
    LuArrowDown, LuArrowLeft, LuArrowRight, LuArrowRightLeft, LuArrowUp, LuAudioLines, LuClipboard, LuCode, LuGitGraph,
    LuHeading1, LuHeading2, LuHeading3, LuHeading4, LuHeading5, LuHeading6, LuImage, LuList, LuListOrdered, LuListTodo,
    LuMessageSquareWarning, LuPilcrow, LuPlus, LuQuote, LuScissors, LuSettings, LuSigma, LuTable, LuTrash2, LuVideo, LuX,
} from 'react-icons/lu'
import { defaultDiagramCode } from '../../extensions/diagram'
import { canPlaceMath, inlineInsertionRange, type MathRanges } from '../../extensions/math-edit'
import type { MediaKind } from '../../extensions/media'
import { findMediaInsertionPosition } from '../../extensions/media-insert'
import { installTouchHandle, isCalloutHeaderGap } from './touch-handle'

interface Props {
    editor: Editor
    portalContainer: RefObject<HTMLDivElement | null>
    onInsertImage?: (position: number) => void
    onInsertMedia: (kind: MediaKind, position: number) => void
    onInsertMath: (ranges: MathRanges) => void
}

type Submenu = 'transform' | 'insert' | 'table'
type TableAction = 'addRowBefore' | 'addRowAfter' | 'addColumnBefore' | 'addColumnAfter' | 'deleteRow' | 'deleteColumn'
type TableTarget = TableRect & { cellPos: number }
type BlockMenuOpenDetail = VizelBlockMenuOpenDetail & { anchor?: HTMLButtonElement; touch?: boolean }
type OpenedBlock = BlockMenuOpenDetail & { tableTarget: TableTarget | null; sheet: boolean; insertionSelection: Selection | null }

const blockMenuLocale = createVizelLocale({
    blockMenu: {
        label: '块菜单',
        delete: '删除',
        copy: '复制',
        cut: '剪切',
        turnInto: '转化为',
    },
    nodeTypes: {
        text: '正文',
        heading1: '一级标题',
        heading2: '二级标题',
        heading3: '三级标题',
        heading4: '四级标题',
        heading5: '五级标题',
        heading6: '六级标题',
        bulletList: '无序列',
        numberedList: '有序列',
        taskList: '任务列',
        quote: '引用',
        code: '代码块',
    },
    dragHandle: {
        ariaLabel: '拖动排序，点击打开块菜单',
    },
})
const blockMenuNodeTypes = createVizelNodeTypes(blockMenuLocale)
const blockMenuHeadingTypes = blockMenuNodeTypes.filter(({ name }) => /^heading[1-6]$/.test(name))
const blockMenuNonHeadingTypes = blockMenuNodeTypes.filter((nodeType) => !blockMenuHeadingTypes.includes(nodeType))
const blockMenuActions = createVizelBlockMenuActions(blockMenuLocale).filter(({ id }) => id !== 'duplicate')
const blockHighlightKey = new PluginKey<DecorationSet>('mdEditorBlockHighlight')
const enabledItem = 'button[role="menuitem"]:not(:disabled, [aria-disabled="true"])'
const tableMenuLabel = '表格'
const wholeTableMenuLabel = '整表'

function focusFirstItem(menu: HTMLElement | null) {
    menu?.querySelector<HTMLElement>(enabledItem)?.focus({ preventScroll: true })
}

function focusDesktopMenu(menu: HTMLDivElement | null) {
    const browser = menu?.ownerDocument.defaultView
    if (!browser || !menu) return

    // Base UI needs its registered item list to track this initial focus.
    const frame = browser.requestAnimationFrame(() => focusFirstItem(menu))
    return () => browser.cancelAnimationFrame(frame)
}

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
    grip.innerHTML = renderVizelIcon('grip', { width: 14, height: 14 })
    button.append(grip)
    return button
}

export function createBlockMenuDragHandle(): ReturnType<typeof createVizelDragHandleExtension> {
    const dragHandle = createVizelDragHandleExtension({ locale: blockMenuLocale })
    let handle: HTMLButtonElement | undefined
    let targetsCell = false
    let targetBlock: Element | null = null
    let currentTarget: Parameters<NonNullable<DragHandlePluginProps['onNodeChange']>>[0] | null = null
    let calloutCard: Element | null = null

    return dragHandle.extend({
        addProseMirrorPlugins() {
            const options = this.options as DragHandleOptions & Pick<DragHandlePluginProps, 'onNodeChange'>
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

            return [new Plugin({
                props: {
                    handleDOMEvents: {
                        mousemove: (_, event) => element.hasAttribute('data-md-editor-touch') || isCalloutHeaderGap(event),
                        mouseleave: () => element.hasAttribute('data-md-editor-touch'),
                    },
                },
                view: (view) => ({ destroy: installTouchHandle(view, element, controller) }),
            }), controller.plugin]
        },
    }).configure({
        render() {
            const element = createBlockMenuButton(document, blockMenuLocale.dragHandle.ariaLabel, 'md-editor-block-handle')
            element.setAttribute('data-vizel-drag-handle', '')
            handle = element
            element.addEventListener('dragstart', (event) => {
                if (!targetsCell && !element.hasAttribute('data-md-editor-touch')) return
                event.preventDefault()
                event.stopImmediatePropagation()
            }, { capture: true })
            element.addEventListener('click', () => {
                if (!currentTarget?.node || !currentTarget.editor.isEditable) return
                const { editor, node, pos } = currentTarget
                if (editor.isDestroyed || editor.state.doc.nodeAt(pos) !== node) return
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
                name: 'alignBlockStart',
                fn: ({ rects }) => targetsCell ? {} : { y: rects.reference.y },
            }],
        },
        onNodeChange(change) {
            currentTarget = change
            const role = change.node?.type.spec.tableRole
            const name = change.node?.type.name
            targetsCell = role === 'cell' || role === 'header_cell'
            if (role === 'table' || targetsCell) handle?.setAttribute('data-md-editor-table-target', targetsCell ? 'cell' : 'table')
            else handle?.removeAttribute('data-md-editor-table-target')
            dragHandle.options.onNodeChange?.(change)

            const target = change.node ? change.editor.view.nodeDOM(change.pos) : null
            targetBlock = target?.nodeType === 1 ? target as Element : null
            calloutCard = !role ? targetBlock?.parentElement?.closest('.md-editor-callout') ?? null : null
            const listItem = name === 'listItem' || name === 'taskItem'
            handle?.classList.toggle('is-visible', !!change.node)
            handle?.classList.toggle('is-list-target', listItem || name === 'bulletList' || name === 'orderedList' || name === 'taskList')
            handle?.classList.toggle('is-marker-list-target', listItem && !calloutCard)
        },
        getReferencedVirtualElement() {
            const touch = handle?.hasAttribute('data-md-editor-touch')
            if (!targetBlock || (!calloutCard && !touch)) return null
            const block = targetBlock
            const card = calloutCard
            const editorDom = currentTarget?.editor.view.dom
            const button = handle
            const centerOnCell = targetsCell
            return {
                contextElement: block,
                getBoundingClientRect() {
                    const rect = block.getBoundingClientRect()
                    const left = card?.getBoundingClientRect().left ?? rect.left
                    if (!touch || !button || !editorDom) return new DOMRect(left, rect.top, 0, rect.height)

                    const viewport = block.ownerDocument.defaultView?.visualViewport
                    const editorRect = editorDom.getBoundingClientRect()
                    const top = Math.max(editorRect.top, viewport?.offsetTop ?? 0)
                    const bottom = Math.min(editorRect.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? block.ownerDocument.documentElement.clientHeight))
                    button.toggleAttribute('data-md-editor-handle-offscreen', rect.bottom <= top || rect.top >= bottom)
                    const height = button.offsetHeight
                    const offset = centerOnCell ? (rect.height - height) / 2 : 0
                    const y = Math.max(top, Math.min(rect.top + offset, bottom - height))
                    return new DOMRect(left, y - offset, 0, rect.height)
                },
            }
        },
        nested: {
            edgeDetection: 'none',
            defaultRules: false,
            rules: [
                ...defaultRules.filter(({ id }) => id !== 'tableStructure'),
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
    } satisfies Partial<DragHandleOptions>)
}

export function createTableBlockMenuHandle(editor: Editor, ownerDocument: Document, getPos: () => number | undefined): HTMLButtonElement {
    const handle = createBlockMenuButton(ownerDocument, wholeTableMenuLabel, 'is-visible md-editor-table-menu-handle')
    handle.title = wholeTableMenuLabel

    handle.addEventListener('click', () => {
        const pos = getPos()
        if (pos === undefined || !editor.isEditable || editor.isDestroyed) return
        const node = editor.state.doc.nodeAt(pos)
        if (node?.type.spec.tableRole !== 'table') return
        const detail: BlockMenuOpenDetail = { editor, pos, node, handleRect: handle.getBoundingClientRect(), anchor: handle }
        ownerDocument.dispatchEvent(new CustomEvent(VIZEL_BLOCK_MENU_EVENT, { detail }))
    })
    return handle
}

function getTableTarget({ editor, pos, node }: BlockMenuOpenDetail): TableTarget | null {
    const { doc } = editor.state
    if (doc.nodeAt(pos) !== node) return null

    const cell = cellAround(doc.resolve(pos + 1))
    if (!cell) return null

    const table = cell.node(-1)
    const tableStart = cell.start(-1)
    const map = TableMap.get(table)
    return { ...map.findCell(cell.pos - tableStart), cellPos: cell.pos, table, tableStart, map }
}

type MenuItemProps = Omit<ComponentProps<'button'>, 'onClick'> & {
    icon: VizelIconProps['name']
    label: string
    shortcut?: string
    iconOnly?: boolean
    onClick?: () => void
}

const blockMenuIcons: Partial<Record<VizelIconProps['name'], IconType>> = {
    arrowDown: LuArrowDown,
    arrowLeft: LuArrowLeft,
    arrowRight: LuArrowRight,
    arrowRightLeft: LuArrowRightLeft,
    arrowUp: LuArrowUp,
    audio: LuAudioLines,
    blockquote: LuQuote,
    bulletList: LuList,
    callout: LuMessageSquareWarning,
    clipboard: LuClipboard,
    codeBlock: LuCode,
    heading1: LuHeading1,
    heading2: LuHeading2,
    heading3: LuHeading3,
    heading4: LuHeading4,
    heading5: LuHeading5,
    heading6: LuHeading6,
    image: LuImage,
    mathBlock: LuSigma,
    mermaid: LuGitGraph,
    orderedList: LuListOrdered,
    paragraph: LuPilcrow,
    plus: LuPlus,
    scissors: LuScissors,
    settings: LuSettings,
    table: LuTable,
    taskList: LuListTodo,
    trash: LuTrash2,
    video: LuVideo,
}

function MenuButton({ icon, label, shortcut, iconOnly, className = '', ...props }: MenuItemProps): ReactElement {
    const { customIcons } = useVizelIconContext()
    const Icon = blockMenuIcons[icon]
    return (
        <button
            {...props}
            type="button"
            role="menuitem"
            aria-label={iconOnly ? label : props['aria-label']}
            className={`vizel-block-menu-item ${className}`}
        >
            <span className="vizel-block-menu-item-icon" aria-hidden="true">
                {Icon && !customIcons?.[icon] ? <Icon /> : <VizelIcon name={icon} />}
            </span>
            {!iconOnly && <span className="vizel-block-menu-item-label">{label}</span>}
            {shortcut && <span className="vizel-block-menu-item-shortcut">{shortcut}</span>}
        </button>
    )
}

function DesktopMenuItem({ label, disabled, onClick, ...props }: MenuItemProps) {
    return <Menu.Item nativeButton closeOnClick={false} label={label} disabled={disabled} onClick={onClick} render={<MenuButton label={label} {...props} />} />
}

export default function BlockMenu({ editor, portalContainer, onInsertImage, onInsertMedia, onInsertMath }: Props): ReactElement | null {
    const [opened, setOpened] = useState<OpenedBlock | null>(null)
    const [submenu, setSubmenu] = useState<Submenu | null>(null)
    const menuRef = useRef<HTMLDivElement>(null)
    const returnFocusTo = useRef<Submenu | null>(null)

    const dismiss = useCallback(() => {
        setOpened(null)
        setSubmenu(null)
    }, [])

    const closePopover = useCallback(() => {
        dismiss()
        if (!editor.isDestroyed) editor.view.dom.focus({ preventScroll: true })
    }, [dismiss, editor])

    useEffect(() => {
        const editorView = editor.view
        const { dom } = editorView
        const { ownerDocument } = dom
        const view = ownerDocument.defaultView
        const surface = dom.parentElement
        if (!view || !surface) return
        let openTimer: number | undefined
        let focusedBeforeHandlePress = false

        const clearTableHover = () => {
            surface.removeAttribute('data-md-editor-table-border-hover')
            surface.removeAttribute('data-md-editor-table-cell-hover')
        }

        const onPointerMove = (event: PointerEvent) => {
            if (event.pointerType === 'touch') return
            let target = event.target instanceof view.Element ? event.target : null
            if (target?.closest('[data-vizel-drag-handle][data-md-editor-table-target="cell"]')) {
                clearTableHover()
                return
            }
            const borderTolerance = 1.5
            if (target === dom || target === surface || target?.closest('[data-vizel-drag-handle]')) {
                // The cell grip or editor gutter can receive the event on the outermost line.
                const tableHitAt = (x: number) => {
                    const hit = editorView.root.elementFromPoint(x, event.clientY)
                    return hit?.closest('.md-editor-table-block') ? hit : null
                }
                target = tableHitAt(event.clientX + borderTolerance) ?? tableHitAt(event.clientX - borderTolerance) ?? target
            }
            const tableBlock = target?.closest('.md-editor-table-block')
            const table = tableBlock && dom.contains(tableBlock) ? tableBlock.querySelector('table') : null
            if (!table) {
                clearTableHover()
                return
            }

            const cell = target?.closest('td, th')
            const hitCell = cell?.closest('table') === table ? cell : null
            const { left, right, top, bottom } = (hitCell ?? table).getBoundingClientRect()
            const distance = Math.min(event.clientX - left, right - event.clientX, event.clientY - top, bottom - event.clientY)
            // A collapsed border can resolve to either adjacent cell or to the table itself.
            surface.toggleAttribute('data-md-editor-table-border-hover', distance >= -borderTolerance && (!hitCell || distance <= borderTolerance))
            surface.toggleAttribute('data-md-editor-table-cell-hover', !!hitCell && distance > borderTolerance)
        }

        const onPointerDown = (event: PointerEvent) => {
            view.clearTimeout(openTimer)
            const handle = event.target instanceof view.Element
                ? event.target.closest('[data-vizel-drag-handle], .md-editor-table-menu-handle') : null
            // The menu opens on click, after the editor may have lost focus.
            focusedBeforeHandlePress = !!handle && dom.parentElement?.contains(handle) === true && dom.contains(editorView.root.activeElement)
        }

        const trigger = createVizelBlockMenuTriggerController({
            onOpen: (detail: BlockMenuOpenDetail) => {
                if (detail.editor !== editor || editor.isDestroyed || !editor.isEditable) return
                view.clearTimeout(openTimer)
                const sheet = detail.touch || view.matchMedia('(max-width: 34rem), (hover: none) and (pointer: coarse)').matches
                const { activeElement } = editorView.root
                const editorHasFocus = activeElement instanceof view.HTMLElement && dom.contains(activeElement)
                const editorHadFocus = focusedBeforeHandlePress || editorHasFocus
                const delayOpen = sheet && editorHadFocus
                const insertionSelection = editorHadFocus ? editor.state.selection : null
                focusedBeforeHandlePress = false

                function openMenu() {
                    if (editor.isDestroyed || !editor.isEditable) return
                    const { doc } = editor.state
                    if (detail.pos >= doc.content.size || doc.nodeAt(detail.pos) !== detail.node) return

                    returnFocusTo.current = null
                    setSubmenu(null)
                    const tableTarget = detail.node.type.spec.tableRole === 'table' ? null : getTableTarget(detail)
                    const child = detail.pos === tableTarget?.cellPos ? detail.node.firstChild : null
                    setOpened(child
                        ? { ...detail, pos: detail.pos + 1, node: child, tableTarget, sheet, insertionSelection }
                        : { ...detail, tableTarget, sheet, insertionSelection })
                }

                if (delayOpen) {
                    if (editorHasFocus) activeElement.blur()
                    openTimer = view.setTimeout(openMenu, 100)
                } else {
                    openMenu()
                }
            },
        })
        surface.addEventListener('pointermove', onPointerMove, true)
        surface.addEventListener('pointerleave', clearTableHover)
        ownerDocument.addEventListener('pointerdown', onPointerDown, true)
        trigger.mount()
        return () => {
            surface.removeEventListener('pointermove', onPointerMove, true)
            surface.removeEventListener('pointerleave', clearTableHover)
            clearTableHover()
            ownerDocument.removeEventListener('pointerdown', onPointerDown, true)
            view.clearTimeout(openTimer)
            trigger.unmount()
        }
    }, [editor])

    useLayoutEffect(() => {
        if (!opened) return
        const { doc } = editor.state
        const { pos, node, tableTarget, anchor } = opened
        const highlights = doc.nodeAt(pos) === node
            ? [Decoration.node(pos, pos + node.nodeSize, { class: 'md-editor-block-highlight' })]
            : []
        if (tableTarget && doc.nodeAt(tableTarget.tableStart - 1) === tableTarget.table) {
            const { map, table, tableStart, top, bottom, left, right } = tableTarget
            for (const [axis, rect] of [
                ['row', { top, bottom, left: 0, right: map.width }],
                ['column', { top: 0, bottom: map.height, left, right }],
            ] as const) {
                for (const offset of map.cellsInRect(rect)) {
                    const cell = table.nodeAt(offset)
                    if (cell) highlights.push(Decoration.node(tableStart + offset, tableStart + offset + cell.nodeSize, {
                        class: `md-editor-table-delete-${axis}`,
                    }))
                }
            }
        }
        editor.registerPlugin(new Plugin<DecorationSet>({
            key: blockHighlightKey,
            state: {
                init: () => DecorationSet.create(doc, highlights),
                apply: (transaction, decorations) => decorations.map(transaction.mapping, transaction.doc),
            },
            props: { decorations: (state) => blockHighlightKey.getState(state) },
        }))
        const handle = anchor ?? editor.view.dom.parentElement?.querySelector('[data-vizel-drag-handle]')
        handle?.setAttribute('aria-expanded', 'true')
        editor.commands.lockDragHandle()
        return () => {
            handle?.removeAttribute('aria-expanded')
            if (editor.isDestroyed) return
            editor.unregisterPlugin(blockHighlightKey)
            editor.commands.unlockDragHandle()
        }
    }, [opened, editor])

    useLayoutEffect(() => {
        const menu = menuRef.current
        if (!opened?.sheet || !menu) return
        if (submenu) {
            menu.scrollTop = 0
            focusFirstItem(menu)
        } else if (returnFocusTo.current) {
            menu.querySelector<HTMLElement>(`[data-block-submenu="${returnFocusTo.current}"]`)?.focus()
            returnFocusTo.current = null
        }
    }, [opened, submenu])

    if (!opened) return null
    const { pos, node, tableTarget, sheet, insertionSelection, anchor } = opened
    const wholeTable = node.type.spec.tableRole === 'table'
    const closeMenu = sheet ? dismiss : closePopover
    const MenuItem = sheet ? MenuButton : DesktopMenuItem
    const turnIntoOptions = blockMenuNonHeadingTypes.filter((nodeType) => {
        if (nodeType.name === 'taskList') return node.type.name !== 'taskItem' && node.type.name !== 'taskList'
        return nodeType.name === 'paragraph' || !nodeType.isActive(editor)
    })
    const spec = buildVizelBlockMenuSpec(blockMenuActions, turnIntoOptions, submenu === 'transform', blockMenuLocale)
    const submenuLabel = submenu === 'table' ? tableMenuLabel : submenu === 'insert' ? '插入' : spec.submenu.root['aria-label']
    const currentHeading = node.type.name === 'heading' ? `heading${node.attrs.level}` : null
    const { doc } = editor.state
    const parent = pos < doc.content.size ? doc.resolve(pos).parent : null
    const tableRole = parent?.type.spec.tableRole
    const currentParagraph = node.type.name === 'paragraph' && (parent === doc || tableRole === 'cell' || tableRole === 'header_cell')
    const canDeleteRow = tableTarget && tableTarget.bottom - tableTarget.top < tableTarget.map.height
    const canDeleteColumn = tableTarget && tableTarget.right - tableTarget.left < tableTarget.map.width

    function closeSubmenu() {
        returnFocusTo.current = submenu
        setSubmenu(null)
    }

    async function writeBlockToClipboard(cut: boolean) {
        const { view } = editor
        const { ownerDocument } = view.dom
        const browser = ownerDocument.defaultView
        const clipboard = browser?.navigator.clipboard

        if (browser && clipboard?.write && browser.ClipboardItem) {
            const selection = NodeSelection.create(editor.state.doc, pos)
            const { dom, text } = view.serializeForClipboard(selection.content())
            try {
                await clipboard.write([new browser.ClipboardItem({
                    'text/html': new Blob([dom.innerHTML], { type: 'text/html' }),
                    'text/plain': new Blob([text], { type: 'text/plain' }),
                })])
                if (cut && !editor.isDestroyed && editor.isEditable && editor.state.doc.nodeAt(pos) === node) {
                    editor.commands.deleteRange({ from: pos, to: pos + node.nodeSize })
                }
                return
            } catch {
                // The editor can still handle the browser's native clipboard event.
            }
        }

        if (editor.isDestroyed || !editor.isEditable || editor.state.doc.nodeAt(pos) !== node) return
        const { doc, selection, storedMarks } = view.state
        editor.commands.setNodeSelection(pos)
        view.focus()
        ownerDocument.execCommand(cut ? 'cut' : 'copy')
        if (!cut && !editor.isDestroyed && view.state.doc === doc) {
            view.dispatch(view.state.tr.setSelection(selection).setStoredMarks(storedMarks))
        }
    }

    function turnInto(nodeType: VizelNodeTypeOption) {
        editor.chain().focus().setNodeSelection(pos).run()
        nodeType.command(editor)
        closeMenu()
    }

    function blockInsertionRange(): Range | null {
        if (editor.isDestroyed || !editor.isEditable) return null
        const { doc } = editor.state
        if (pos >= doc.content.size || doc.nodeAt(pos) !== node) return null

        const block = doc.resolve(pos)
        const end = block.depth === 0 ? pos + node.nodeSize : block.after(1)
        const replaceEmptyParagraph = block.depth === 0 && node.type.name === 'paragraph' && node.childCount === 0
        return { from: replaceEmptyParagraph ? pos : end, to: end }
    }

    function insertBlock(content: JSONContent, cursorOffset?: number): boolean {
        const range = blockInsertionRange()
        if (!range) return false
        const { from } = range

        const chain = editor.chain()
            .focus()
            .insertContentAt(range, content, { updateSelection: false })
        const selection = cursorOffset === undefined ? chain.setNodeSelection(from) : chain.setTextSelection(from + cursorOffset)
        return selection.scrollIntoView().run()
    }

    function insertAndClose(content: JSONContent, cursorOffset?: number) {
        closeMenu()
        insertBlock(content, cursorOffset)
    }

    function startMediaInsertion(kind: MediaKind) {
        if (editor.isDestroyed || !editor.isEditable) return
        const position = findMediaInsertionPosition(editor.state.doc, node, pos, kind, insertionSelection)
        closeMenu()
        if (position !== null) onInsertMedia(kind, position)
    }

    function startMathInsertion() {
        const block = blockInsertionRange()
        const { doc, selection } = editor.state
        closeMenu()
        if (!block) return

        const caret = inlineInsertionRange(selection)
        const end = pos + node.nodeSize - 1
        const inlineRange = caret && caret.from > pos && caret.from <= end ? caret : { from: end, to: end }
        const inline = (node.inlineContent || inlineRange === caret) && canPlaceMath(doc, inlineRange, 'inline')
            ? inlineRange
            : block
        onInsertMath({ inline, block })
    }

    function insertTable() {
        // Each cell needs its own node identity for the hover handle to follow it.
        insertAndClose({
            type: 'table',
            content: Array.from({ length: 3 }, (_, row) => ({
                type: 'tableRow',
                content: Array.from({ length: 3 }, () => ({
                    type: row === 0 ? 'tableHeader' : 'tableCell',
                    content: [{ type: 'paragraph' }],
                })),
            })),
        }, 4) // table → row → cell → paragraph content
    }

    function runTableAction(action: TableAction) {
        closeMenu()
        const { doc } = editor.state
        if (!tableTarget || doc.nodeAt(tableTarget.tableStart - 1) !== tableTarget.table) return

        const { cellPos, table, tableStart, map, top, bottom } = tableTarget
        const selection = Selection.findFrom(doc.resolve(cellPos + 1), 1, true)
        if (!selection || cellAround(selection.$from)?.pos !== cellPos) return

        const chain = editor.chain().command(({ tr }) => {
            tr.setSelection(selection)
            return true
        })[action]()
        const insertedAboveHeader = action === 'addRowBefore' && top === 0
        const insertedColumn = action === 'addColumnBefore' || action === 'addColumnAfter'
        if (insertedAboveHeader || (insertedColumn && rowIsHeader(map, table, 0))) {
            chain.command(({ tr }) => {
                const updated = tr.doc.nodeAt(tableStart - 1)
                const firstRow = updated?.firstChild
                if (!updated || !firstRow) return false

                const { tableHeader, tableCell } = editor.schema.nodes
                // Markdown uses the first row as its header, including new cells at its edges.
                firstRow.forEach((cell, offset, column) => {
                    if (cell.type === tableHeader && !insertedAboveHeader) return
                    const attrs = { ...cell.attrs }
                    if (insertedAboveHeader) {
                        const previousOffset = map.map[column]
                        const previous = table.nodeAt(previousOffset)
                        if (previous) {
                            const width = previous.attrs.colwidth?.[column - map.colCount(previousOffset)]
                            attrs.align = previous.attrs.align
                            attrs.textAlign = previous.attrs.textAlign
                            attrs.colwidth = width ? [width] : null
                        }
                    }
                    tr.setNodeMarkup(tableStart + offset + 1, tableHeader, attrs, cell.marks)
                })
                if (insertedAboveHeader) {
                    updated.maybeChild(1)?.forEach((cell, offset) => {
                        if (cell.type !== tableCell) tr.setNodeMarkup(tableStart + firstRow.nodeSize + offset + 1, tableCell, cell.attrs, cell.marks)
                    })
                }
                return true
            })
        }
        // GFM requires a header row. Promote the next row when deleting the header.
        if (action === 'deleteRow' && top === 0 && table.maybeChild(bottom)?.firstChild?.type.name === 'tableCell') {
            chain.toggleHeaderRow()
        }
        chain.focus().run()
    }

    function handleSheetKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (!(event.target instanceof HTMLElement)) return

        const trigger = event.target.dataset.blockSubmenu
        if (event.key === 'ArrowRight' && (trigger === 'insert' || trigger === 'transform' || trigger === 'table')) {
            event.preventDefault()
            setSubmenu(trigger)
            return
        }
        if (event.key === 'ArrowLeft' && submenu) {
            event.preventDefault()
            closeSubmenu()
            return
        }

        const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(enabledItem)]
        const index = items.findIndex((item) => item === event.target)
        let next: HTMLButtonElement | undefined
        switch (event.key) {
            case 'ArrowDown':
                next = items[(index + 1) % items.length]
                break
            case 'ArrowUp':
                next = items[(index - 1 + items.length) % items.length]
                break
            case 'Home':
                next = items[0]
                break
            case 'End':
                next = items.at(-1)
                break
            default:
                return
        }
        event.preventDefault()
        next?.focus()
    }

    function renderSubmenu(page: Submenu, icon: MenuItemProps['icon'], label: string, items: ReactNode) {
        const triggerProps = { icon, label, className: 'vizel-block-menu-submenu-trigger' }
        if (sheet) {
            return (
                <MenuButton
                    {...triggerProps}
                    data-block-submenu={page}
                    aria-haspopup="menu"
                    aria-expanded={submenu === page}
                    onClick={() => setSubmenu(page)}
                />
            )
        }
        return (
            <Menu.SubmenuRoot closeParentOnEsc>
                <Menu.SubmenuTrigger nativeButton delay={0} label={label} render={<MenuButton {...triggerProps} />} />
                <Menu.Portal container={portalContainer}>
                    <Menu.Positioner className="md-editor-block-menu-positioner md-editor-block-submenu-positioner" positionMethod="fixed" sideOffset={9} collisionPadding={8}>
                        <Menu.Popup className="vizel-block-menu md-editor-block-menu md-editor-block-submenu" data-vizel-block-menu="" data-submenu={page} aria-label={label}>
                            {items}
                        </Menu.Popup>
                    </Menu.Positioner>
                </Menu.Portal>
            </Menu.SubmenuRoot>
        )
    }

    const insertItems = (
        <>
            <MenuItem icon="codeBlock" label="代码块" onClick={() => insertAndClose({ type: 'codeBlock' }, 1)} />
            <MenuItem icon="mermaid" label="流程图" onClick={() => insertAndClose({
                type: 'diagram',
                attrs: { type: 'mermaid', code: defaultDiagramCode },
            })} />
            <MenuItem icon="mathBlock" label="公式" onClick={startMathInsertion} />
            <MenuItem icon="callout" label="提示块" onClick={() => insertAndClose({
                type: 'callout',
                attrs: { kind: 'tip', syntax: 'github' },
                content: [{ type: 'paragraph' }],
            }, 2)} />
            <MenuItem icon="table" label="表格" onClick={insertTable} />
            {onInsertImage && (
                <MenuItem icon="image" label="图片" onClick={() => {
                    closeMenu()
                    if (editor.state.doc.nodeAt(pos) !== node) return

                    // A blank list item or quote can contain a single empty text block.
                    let emptyBlock = node
                    let contentStart = pos + 1
                    while (!emptyBlock.isTextblock && emptyBlock.childCount === 1 && emptyBlock.firstChild) {
                        emptyBlock = emptyBlock.firstChild
                        contentStart += 1
                    }
                    const position = emptyBlock.isTextblock && emptyBlock.childCount === 0 ? contentStart : pos + node.nodeSize
                    onInsertImage(position)
                }} />
            )}
            <MenuItem icon="audio" label="音频" onClick={() => startMediaInsertion('audio')} />
            <MenuItem icon="video" label="视频" onClick={() => startMediaInsertion('video')} />
        </>
    )

    const tableItems = tableTarget && (
        <>
            <MenuItem icon="arrowUp" label="上方插行" onClick={() => runTableAction('addRowBefore')} />
            <MenuItem icon="arrowDown" label="下方插行" onClick={() => runTableAction('addRowAfter')} />
            <MenuItem icon="arrowLeft" label="左侧插列" onClick={() => runTableAction('addColumnBefore')} />
            <MenuItem icon="arrowRight" label="右侧插列" onClick={() => runTableAction('addColumnAfter')} />
            <div className="vizel-block-menu-divider" />
            <MenuItem
                icon="trash"
                label="当前行"
                aria-label="删除当前行"
                className="is-destructive"
                data-table-delete={canDeleteRow ? 'row' : undefined}
                disabled={!canDeleteRow}
                onClick={() => runTableAction('deleteRow')}
            />
            <MenuItem
                icon="trash"
                label="当前列"
                aria-label="删除当前列"
                className="is-destructive"
                data-table-delete={canDeleteColumn ? 'column' : undefined}
                disabled={!canDeleteColumn}
                onClick={() => runTableAction('deleteColumn')}
            />
        </>
    )

    const transformItems = (
        <>
            <div className="md-editor-block-heading-options" role="group" aria-label="标题级别">
                {blockMenuHeadingTypes.map((nodeType) => {
                    const current = nodeType.name === currentHeading
                    return (
                        <MenuItem
                            key={nodeType.name}
                            icon={nodeType.icon}
                            label={nodeType.label}
                            title={sheet ? undefined : nodeType.label}
                            iconOnly
                            aria-current={current || undefined}
                            disabled={current}
                            onClick={() => turnInto(nodeType)}
                        />
                    )
                })}
            </div>
            {spec.submenu.sections.flatMap((section) => section.items.map(({ key, data: { nodeType } }) => {
                const current = nodeType.name === 'paragraph' && currentParagraph
                return (
                    <MenuItem
                        key={key}
                        icon={nodeType.icon}
                        label={nodeType.label}
                        aria-current={current || undefined}
                        disabled={current}
                        onClick={() => turnInto(nodeType)}
                    />
                )
            }))}
        </>
    )

    const primaryItems = (
        <>
            {spec.sections.map((section, index) => (
                <div key={section.key} className="md-editor-block-menu-section">
                    {index > 0 && <div className="vizel-block-menu-divider" />}
                    {section.items.map(({ key, data: { action, isDestructive } }) => (
                        <MenuItem
                            key={key}
                            icon={action.icon}
                            label={action.label}
                            shortcut={action.shortcut}
                            className={isDestructive ? 'is-destructive' : undefined}
                            disabled={action.isEnabled ? !action.isEnabled(editor, node) : undefined}
                            onClick={() => {
                                if (editor.state.doc.nodeAt(pos) === node) {
                                    if (action.id === 'copy' || (wholeTable && action.id === 'cut')) {
                                        void writeBlockToClipboard(action.id === 'cut')
                                    } else {
                                        action.run(editor, pos, node)
                                    }
                                }
                                closeMenu()
                            }}
                        />
                    ))}
                </div>
            ))}
            <div className="vizel-block-menu-divider" />
            {!wholeTable && renderSubmenu('transform', spec.submenuTrigger.iconName, spec.submenuTrigger.label, transformItems)}
            {renderSubmenu('insert', 'plus', '插入', insertItems)}
            {tableTarget && renderSubmenu('table', 'settings', tableMenuLabel, tableItems)}
            {opened.touch && tableTarget && (
                <MenuItem icon="settings" label={wholeTableMenuLabel} onClick={() => {
                    const { table, tableStart } = tableTarget
                    if (editor.state.doc.nodeAt(tableStart - 1) === table) {
                        setOpened({ ...opened, pos: tableStart - 1, node: table, tableTarget: null, insertionSelection: null })
                        focusFirstItem(menuRef.current)
                    }
                }} />
            )}
        </>
    )

    if (sheet) {
        const title = submenu ? submenuLabel : wholeTable ? wholeTableMenuLabel : '块操作'
        const items = submenu === 'insert' ? insertItems : submenu === 'table' ? tableItems : submenu === 'transform' ? transformItems : primaryItems
        return (
            <Drawer.Root open onOpenChange={(open, details) => {
                if (open) return
                if (submenu && details.reason === 'escape-key') {
                    details.cancel()
                    closeSubmenu()
                } else {
                    dismiss()
                }
            }}>
                <Drawer.Portal container={portalContainer}>
                    <Drawer.Backdrop className="md-editor-block-sheet-backdrop" />
                    <Drawer.Viewport className="md-editor-block-sheet-viewport">
                        <Drawer.Popup
                            className="md-editor-block-sheet"
                            initialFocus={() => menuRef.current?.querySelector<HTMLElement>(enabledItem) ?? true}
                            finalFocus={() => editor.isDestroyed ? false : editor.view.dom}
                        >
                            <div className="md-editor-block-sheet-header">
                                {submenu && (
                                    <button type="button" className="md-editor-block-sheet-control" aria-label="返回块操作" onClick={closeSubmenu}>
                                        <LuArrowLeft aria-hidden="true" />
                                    </button>
                                )}
                                <Drawer.Title className="md-editor-block-sheet-title">{title}</Drawer.Title>
                                <Drawer.Close className="md-editor-block-sheet-control" aria-label="关闭块菜单">
                                    <LuX aria-hidden="true" />
                                </Drawer.Close>
                            </div>
                            <Drawer.Content
                                ref={menuRef}
                                className="vizel-block-menu md-editor-block-menu md-editor-block-sheet-menu"
                                role="menu"
                                aria-label={title}
                                data-page={submenu ?? 'main'}
                                data-vizel-block-menu=""
                                onKeyDown={handleSheetKeyDown}
                            >
                                {items}
                            </Drawer.Content>
                        </Drawer.Popup>
                    </Drawer.Viewport>
                </Drawer.Portal>
            </Drawer.Root>
        )
    }

    const handle = anchor ?? editor.view.dom.parentElement?.querySelector('[data-vizel-drag-handle]')
    return (
        <Menu.Root open modal={false} onOpenChange={(open, { reason }) => {
            if (!open) {
                if (reason === 'focus-out') dismiss()
                else closePopover()
            }
        }}>
            <Menu.Portal container={portalContainer} className="md-editor-block-menu-portal">
                <Menu.Positioner className="md-editor-block-menu-positioner" anchor={handle} positionMethod="fixed" align="start" sideOffset={4} collisionPadding={8}>
                    <Menu.Popup
                        ref={focusDesktopMenu}
                        finalFocus={false}
                        className="vizel-block-menu md-editor-block-menu"
                        data-vizel-block-menu=""
                        aria-label={wholeTable ? wholeTableMenuLabel : spec.root['aria-label']}
                        onKeyDownCapture={(event) => {
                            if (event.key !== 'Tab') return
                            // The external drag handle opens the menu. Resume tab order from the editor.
                            event.stopPropagation()
                            closePopover()
                        }}
                    >
                        {primaryItems}
                    </Menu.Popup>
                </Menu.Positioner>
            </Menu.Portal>
        </Menu.Root>
    )
}
