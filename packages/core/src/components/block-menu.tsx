import { Drawer } from '@base-ui/react/drawer'
import { defaultRules, type DragHandleOptions } from '@tiptap/extension-drag-handle'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { NodeSelection, Plugin, PluginKey, Selection } from '@tiptap/pm/state'
import { TableMap, cellAround, type TableRect } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Editor, JSONContent } from '@tiptap/react'
import {
    buildVizelBlockMenuSpec,
    createVizelBlockMenuActions,
    createVizelBlockMenuTriggerController,
    createVizelDragHandleExtension,
    createVizelLocale,
    createVizelNodeTypes,
    createVizelPopoverController,
    type VizelBlockMenuOpenDetail,
    type VizelNodeTypeOption,
} from '@vizel/core'
import { VizelIcon, useVizelIconContext, type VizelIconProps } from '@vizel/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactElement, type RefObject } from 'react'
import type { IconType } from 'react-icons'
import {
    LuArrowDown, LuArrowLeft, LuArrowRight, LuArrowRightLeft, LuClipboard, LuCode, LuCopyPlus, LuGitGraph,
    LuHeading1, LuHeading2, LuHeading3, LuHeading4, LuHeading5, LuHeading6, LuImage, LuList, LuListOrdered,
    LuMessageSquareWarning, LuPilcrow, LuPlus, LuQuote, LuScissors, LuSigma, LuTable, LuTrash2, LuX,
} from 'react-icons/lu'
import { defaultDiagramCode } from './diagram'
import { canPlaceMath, inlineInsertionRange, type MathRange, type MathRanges } from './math-edit'

interface Props {
    editor: Editor
    portalContainer: RefObject<HTMLDivElement | null>
    onInsertImage?: (position: number) => void
    onInsertMath: (ranges: MathRanges) => void
}

type Submenu = 'transform' | 'insert' | 'table'
type TableAction = 'addRowAfter' | 'addColumnAfter' | 'deleteRow' | 'deleteColumn'
type TableTarget = TableRect & { cellPos: number }
type OpenedBlock = VizelBlockMenuOpenDetail & { tableTarget: TableTarget | null; sheet: boolean }

const blockMenuLocale = createVizelLocale({
    blockMenu: {
        label: '块菜单',
        delete: '删除',
        duplicate: '复制块',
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
        quote: '引用',
        code: '代码块',
    },
    dragHandle: {
        ariaLabel: '拖动排序，点击打开块菜单',
    },
})
const blockMenuNodeTypes = createVizelNodeTypes(blockMenuLocale).filter(({ name }) => name !== 'taskList')
const blockMenuHeadingTypes = blockMenuNodeTypes.filter(({ name }) => /^heading[1-6]$/.test(name))
const blockMenuNonHeadingTypes = blockMenuNodeTypes.filter((nodeType) => !blockMenuHeadingTypes.includes(nodeType))
const blockMenuActions = createVizelBlockMenuActions(blockMenuLocale)
const blockHighlightKey = new PluginKey<DecorationSet>('mdEditorBlockHighlight')
const enabledItem = 'button[role="menuitem"]:not(:disabled)'

export function createBlockMenuDragHandle(): ReturnType<typeof createVizelDragHandleExtension> {
    const dragHandle = createVizelDragHandleExtension({ locale: blockMenuLocale })
    let targetsCell = false

    return dragHandle.configure({
        render() {
            const element: HTMLElement = dragHandle.options.render()
            element.addEventListener('dragstart', (event) => {
                if (!targetsCell) return
                event.preventDefault()
                event.stopImmediatePropagation()
            }, { capture: true })
            return element
        },
        onNodeChange(change) {
            const role = change.node?.type.spec.tableRole
            targetsCell = role === 'cell' || role === 'header_cell'
            dragHandle.options.onNodeChange?.(change)
        },
        nested: {
            edgeDetection: 'none',
            defaultRules: false,
            rules: [
                ...defaultRules.filter(({ id }) => id !== 'tableStructure'),
                {
                    id: 'tableStructure',
                    // Cell padding can open the block menu without making the cell draggable.
                    evaluate: ({ node }) => node.type.spec.tableRole === 'row' ? 1000 : 0,
                },
            ],
        },
    } satisfies Partial<DragHandleOptions>)
}

function getTableTarget({ editor, pos, node }: VizelBlockMenuOpenDetail): TableTarget | null {
    const { doc } = editor.state
    if (doc.nodeAt(pos) !== node) return null

    const cell = cellAround(doc.resolve(pos + 1))
    if (!cell) return null

    const table = cell.node(-1)
    const tableStart = cell.start(-1)
    const map = TableMap.get(table)
    return { ...map.findCell(cell.pos - tableStart), cellPos: cell.pos, table, tableStart, map }
}

type MenuItemProps = ComponentProps<'button'> & {
    icon: VizelIconProps['name']
    label: string
    shortcut?: string
    iconOnly?: boolean
}

const blockMenuIcons: Partial<Record<VizelIconProps['name'], IconType>> = {
    arrowDown: LuArrowDown,
    arrowRight: LuArrowRight,
    arrowRightLeft: LuArrowRightLeft,
    blockquote: LuQuote,
    bulletList: LuList,
    callout: LuMessageSquareWarning,
    clipboard: LuClipboard,
    codeBlock: LuCode,
    copyPlus: LuCopyPlus,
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
    table: LuTable,
    trash: LuTrash2,
}

function MenuItem({ icon, label, shortcut, iconOnly, className = '', ...props }: MenuItemProps): ReactElement {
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

export default function BlockMenu({ editor, portalContainer, onInsertImage, onInsertMath }: Props): ReactElement | null {
    const [opened, setOpened] = useState<OpenedBlock | null>(null)
    const [submenu, setSubmenu] = useState<Submenu | null>(null)
    const [flipSubmenu, setFlipSubmenu] = useState(false)
    const menuRef = useRef<HTMLDivElement>(null)
    const submenuRef = useRef<HTMLDivElement>(null)
    const focusSubmenuOnOpen = useRef(false)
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
        if (!view) return

        let openTimer: number | undefined
        let focusedBeforeHandlePress = false

        const onPointerDown = (event: PointerEvent) => {
            view.clearTimeout(openTimer)
            const handle = dom.parentElement?.querySelector('[data-vizel-drag-handle]')
            // The drag handle opens on mouseup, after the editor may have lost focus.
            focusedBeforeHandlePress = event.target instanceof view.Node && handle?.contains(event.target) === true
                && dom.contains(editorView.root.activeElement)
        }

        const trigger = createVizelBlockMenuTriggerController({
            onOpen: (detail) => {
                if (detail.editor !== editor || editor.isDestroyed || !editor.isEditable) return
                view.clearTimeout(openTimer)
                const sheet = view.matchMedia('(max-width: 34rem), (hover: none) and (pointer: coarse)').matches
                const { activeElement } = editorView.root
                const editorHasFocus = activeElement instanceof view.HTMLElement && dom.contains(activeElement)
                const delayOpen = sheet && (focusedBeforeHandlePress || editorHasFocus)
                focusedBeforeHandlePress = false

                function openMenu() {
                    if (editor.isDestroyed || !editor.isEditable) return
                    const { doc } = editor.state
                    if (detail.pos >= doc.content.size || doc.nodeAt(detail.pos) !== detail.node) return

                    focusSubmenuOnOpen.current = false
                    returnFocusTo.current = null
                    setSubmenu(null)
                    const tableTarget = getTableTarget(detail)
                    const child = detail.pos === tableTarget?.cellPos ? detail.node.firstChild : null
                    setOpened(child
                        ? { ...detail, pos: detail.pos + 1, node: child, tableTarget, sheet }
                        : { ...detail, tableTarget, sheet })
                }

                if (delayOpen) {
                    if (editorHasFocus) activeElement.blur()
                    openTimer = view.setTimeout(openMenu, 100)
                } else {
                    openMenu()
                }
            },
        })
        ownerDocument.addEventListener('pointerdown', onPointerDown, true)
        trigger.mount()
        return () => {
            ownerDocument.removeEventListener('pointerdown', onPointerDown, true)
            view.clearTimeout(openTimer)
            trigger.unmount()
        }
    }, [editor])

    useLayoutEffect(() => {
        if (!opened) return
        const popover = opened.sheet ? null : createVizelPopoverController({
            getAnchor: () => editor.view.dom.parentElement?.querySelector<HTMLElement>('[data-vizel-drag-handle]') ?? null,
            getBody: () => menuRef.current,
            placement: 'bottom-start',
            onDismiss: closePopover,
        })
        const { doc } = editor.state
        const { pos, node, tableTarget } = opened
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
        editor.commands.lockDragHandle()
        if (popover) {
            popover.mount()
            menuRef.current?.querySelector<HTMLElement>(enabledItem)?.focus({ preventScroll: true })
        }
        return () => {
            popover?.unmount()
            if (editor.isDestroyed) return
            editor.unregisterPlugin(blockHighlightKey)
            editor.commands.unlockDragHandle()
        }
    }, [opened, editor, closePopover])

    useLayoutEffect(() => {
        const menu = menuRef.current
        if (!opened || !menu) return
        if (!submenu) {
            const trigger = returnFocusTo.current
            if (trigger) menu.querySelector<HTMLElement>(`[data-block-submenu="${trigger}"]`)?.focus({ preventScroll: !opened.sheet })
            returnFocusTo.current = null
            return
        }
        if (opened.sheet) menu.scrollTop = 0
        if (focusSubmenuOnOpen.current) {
            const page = opened.sheet ? menu : submenuRef.current
            page?.querySelector<HTMLElement>(enabledItem)?.focus({ preventScroll: true })
        }
        focusSubmenuOnOpen.current = false
        if (opened.sheet) return

        const panel = submenuRef.current
        const trigger = menu.querySelector<HTMLElement>(`[data-block-submenu="${submenu}"]`)
        const view = menu.ownerDocument.defaultView
        if (!panel || !trigger || !view) return

        const positionPanel = () => {
            const { left, top } = menu.getBoundingClientRect()
            const { clientWidth, clientHeight } = menu.ownerDocument.documentElement
            const margin = 8
            const gap = 4
            // Use layout dimensions so the parent menu's entry scale doesn't shift the submenu.
            const leftSpace = left - gap - margin
            const rightSpace = clientWidth - left - menu.offsetWidth - gap - margin
            panel.style.maxInlineSize = ''
            const flip = panel.offsetWidth > rightSpace && leftSpace > rightSpace
            setFlipSubmenu(flip)
            panel.style.maxInlineSize = `${Math.max(0, flip ? leftSpace : rightSpace)}px`

            const anchorTop = top + menu.clientTop + trigger.offsetTop
            const panelTop = Math.max(margin, Math.min(anchorTop, clientHeight - margin - panel.offsetHeight))
            panel.style.top = `${panelTop - top - menu.clientTop}px`
        }
        positionPanel()
        let resizeFrame = 0
        const onResize = () => {
            view.cancelAnimationFrame(resizeFrame)
            resizeFrame = view.requestAnimationFrame(positionPanel)
        }
        view.addEventListener('resize', onResize)
        return () => {
            view.removeEventListener('resize', onResize)
            view.cancelAnimationFrame(resizeFrame)
        }
    }, [opened, submenu])

    if (!opened) return null
    const { pos, node, tableTarget, sheet } = opened
    const closeMenu = sheet ? dismiss : closePopover
    const turnIntoOptions = blockMenuNonHeadingTypes.filter((nodeType) => nodeType.name === 'paragraph' || !nodeType.isActive(editor))
    const spec = buildVizelBlockMenuSpec(blockMenuActions, turnIntoOptions, submenu === 'transform', blockMenuLocale)
    const submenuLabel = submenu === 'table' ? '表格操作' : submenu === 'insert' ? '插入' : spec.submenu.root['aria-label']
    const currentHeading = node.type.name === 'heading' ? `heading${node.attrs.level}` : null
    const { doc } = editor.state
    const parent = pos < doc.content.size ? doc.resolve(pos).parent : null
    const tableRole = parent?.type.spec.tableRole
    const currentParagraph = node.type.name === 'paragraph' && (parent === doc || tableRole === 'cell' || tableRole === 'header_cell')

    function openSubmenu(next: Submenu, focus: boolean) {
        if (submenu === next) {
            const page = sheet ? menuRef.current : submenuRef.current
            if (focus) page?.querySelector<HTMLElement>(enabledItem)?.focus({ preventScroll: true })
            return
        }
        focusSubmenuOnOpen.current = focus
        setSubmenu(next)
    }

    function closeSubmenu() {
        returnFocusTo.current = submenu
        setSubmenu(null)
    }

    function turnInto(nodeType: VizelNodeTypeOption) {
        editor.chain().focus().setNodeSelection(pos).run()
        nodeType.command(editor)
        closeMenu()
    }

    function blockInsertionRange(): MathRange | null {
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
        closeMenu()
        if (editor.state.doc.nodeAt(pos) !== node) return

        editor.chain().command(({ tr }) => {
            const block = tr.doc.resolve(pos)
            if (block.depth === 0 && node.type.name === 'paragraph' && node.childCount === 0) {
                tr.setSelection(NodeSelection.create(tr.doc, pos))
            } else {
                const end = block.depth === 0 ? pos + node.nodeSize : block.after(1)
                tr.setSelection(new GapCursor(tr.doc.resolve(end)))
            }
            return true
        }).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).focus().run()
    }

    function runTableAction(action: TableAction) {
        closeMenu()
        const { doc } = editor.state
        if (!tableTarget || doc.nodeAt(tableTarget.tableStart - 1) !== tableTarget.table) return

        const { cellPos, table, top, bottom } = tableTarget
        const selection = Selection.findFrom(doc.resolve(cellPos + 1), 1, true)
        if (!selection || cellAround(selection.$from)?.pos !== cellPos) return

        const chain = editor.chain().command(({ tr }) => {
            tr.setSelection(selection)
            return true
        })[action]()
        // GFM requires a header row. Promote the next row when deleting the header.
        if (action === 'deleteRow' && top === 0 && table.maybeChild(bottom)?.firstChild?.type.name === 'tableCell') {
            chain.toggleHeaderRow()
        }
        chain.focus().run()
    }

    function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (!(event.target instanceof HTMLElement)) return
        const activeMenu = event.target.closest('[role="menu"]')
        if (!activeMenu) return

        const trigger = event.target.dataset.blockSubmenu
        if (event.key === 'ArrowRight' && (trigger === 'insert' || trigger === 'transform' || trigger === 'table')) {
            event.preventDefault()
            openSubmenu(trigger, true)
            return
        }
        if (event.key === 'ArrowLeft' && submenu && (sheet || activeMenu === submenuRef.current)) {
            event.preventDefault()
            closeSubmenu()
            return
        }

        const items = [...activeMenu.querySelectorAll<HTMLButtonElement>(enabledItem)]
            .filter((item) => item.closest('[role="menu"]') === activeMenu)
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
                                action.run(editor, pos, node)
                                closeMenu()
                            }}
                        />
                    ))}
                </div>
            ))}
            <div className="vizel-block-menu-divider" />
            <MenuItem
                icon={spec.submenuTrigger.iconName}
                label={spec.submenuTrigger.label}
                className="vizel-block-menu-submenu-trigger"
                data-block-submenu="transform"
                aria-haspopup="menu"
                aria-expanded={submenu === 'transform'}
                onMouseEnter={sheet ? undefined : () => openSubmenu('transform', false)}
                onClick={() => openSubmenu('transform', true)}
            />
            <MenuItem
                icon="plus"
                label="插入"
                className="vizel-block-menu-submenu-trigger"
                data-block-submenu="insert"
                aria-haspopup="menu"
                aria-expanded={submenu === 'insert'}
                onMouseEnter={sheet ? undefined : () => openSubmenu('insert', false)}
                onClick={() => openSubmenu('insert', true)}
            />
            {tableTarget && (
                <MenuItem
                    icon="table"
                    label="表格操作"
                    className="vizel-block-menu-submenu-trigger"
                    data-block-submenu="table"
                    aria-haspopup="menu"
                    aria-expanded={submenu === 'table'}
                    onMouseEnter={sheet ? undefined : () => openSubmenu('table', false)}
                    onClick={() => openSubmenu('table', true)}
                />
            )}
        </>
    )

    const secondaryItems = submenu && (
        <>
            {submenu === 'insert' ? (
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
                </>
            ) : submenu === 'table' && tableTarget ? (
                <>
                    <MenuItem icon="arrowDown" label="在下方插入行" onClick={() => runTableAction('addRowAfter')} />
                    <MenuItem icon="arrowRight" label="在右侧插入列" onClick={() => runTableAction('addColumnAfter')} />
                    <div className="vizel-block-menu-divider" />
                    <MenuItem
                        icon="trash"
                        label="删除当前行"
                        className="is-destructive"
                        data-table-delete="row"
                        disabled={tableTarget.bottom - tableTarget.top >= tableTarget.map.height}
                        onClick={() => runTableAction('deleteRow')}
                    />
                    <MenuItem
                        icon="trash"
                        label="删除当前列"
                        className="is-destructive"
                        data-table-delete="column"
                        disabled={tableTarget.right - tableTarget.left >= tableTarget.map.width}
                        onClick={() => runTableAction('deleteColumn')}
                    />
                </>
            ) : (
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
            )}
        </>
    )

    if (sheet) {
        const title = submenu ? submenuLabel : '块操作'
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
                                onKeyDown={handleMenuKeyDown}
                            >
                                {submenu ? secondaryItems : primaryItems}
                            </Drawer.Content>
                        </Drawer.Popup>
                    </Drawer.Viewport>
                </Drawer.Portal>
            </Drawer.Root>
        )
    }

    return (
        <div ref={menuRef} className="vizel-block-menu md-editor-block-menu" {...spec.root} data-vizel-block-menu="" onKeyDown={handleMenuKeyDown}>
            {primaryItems}
            {secondaryItems && (
                <div
                    ref={submenuRef}
                    className={`vizel-block-menu-submenu${flipSubmenu ? ' vizel-block-menu-submenu--left' : ''}`}
                    role="menu"
                    data-submenu={submenu}
                    aria-label={submenuLabel}
                >
                    {secondaryItems}
                </div>
            )}
        </div>
    )
}
