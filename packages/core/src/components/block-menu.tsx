import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/react'
import {
    buildVizelBlockMenuSpec,
    createVizelBlockMenuActions,
    createVizelBlockMenuTriggerController,
    createVizelDragHandleExtension,
    createVizelLocale,
    createVizelNodeTypes,
    createVizelPopoverController,
    getVizelTurnIntoOptions,
    shouldFlipSubmenu,
    type VizelBlockMenuOpenDetail,
} from '@vizel/core'
import { VizelIcon, type VizelIconProps } from '@vizel/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactElement } from 'react'

interface Props {
    editor: Editor
    onInsertImage?: (position: number) => void
}

type Submenu = 'transform' | 'insert'

const blockMenuLocale = createVizelLocale({
    blockMenu: {
        label: '块菜单',
        delete: '删除',
        duplicate: '复制块',
        copy: '复制到剪贴板',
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
        bulletList: '无序列表',
        numberedList: '有序列表',
        quote: '引用',
        code: '代码块',
    },
    dragHandle: {
        ariaLabel: '拖动排序，点击打开块菜单',
    },
})
const blockMenuNodeTypes = createVizelNodeTypes(blockMenuLocale).filter(({ name }) => name !== 'taskList')
const blockMenuActions = createVizelBlockMenuActions(blockMenuLocale)
const blockHighlightKey = new PluginKey<DecorationSet>('mdEditorBlockHighlight')
const enabledItem = 'button[role="menuitem"]:not(:disabled)'

export function createBlockMenuDragHandle(): ReturnType<typeof createVizelDragHandleExtension> {
    return createVizelDragHandleExtension({ locale: blockMenuLocale })
}

type MenuItemProps = ComponentProps<'button'> & { icon: VizelIconProps['name']; label: string; shortcut?: string }

function MenuItem({ icon, label, shortcut, className = '', ...props }: MenuItemProps): ReactElement {
    return (
        <button {...props} type="button" role="menuitem" className={`vizel-block-menu-item ${className}`}>
            <span className="vizel-block-menu-item-icon"><VizelIcon name={icon} /></span>
            <span className="vizel-block-menu-item-label">{label}</span>
            {shortcut && <span className="vizel-block-menu-item-shortcut">{shortcut}</span>}
        </button>
    )
}

export default function BlockMenu({ editor, onInsertImage }: Props): ReactElement | null {
    const [opened, setOpened] = useState<VizelBlockMenuOpenDetail | null>(null)
    const [submenu, setSubmenu] = useState<Submenu | null>(null)
    const [flipSubmenu, setFlipSubmenu] = useState(false)
    const menuRef = useRef<HTMLDivElement>(null)
    const submenuRef = useRef<HTMLDivElement>(null)
    const focusSubmenuOnOpen = useRef(false)

    const closeMenu = useCallback(() => {
        setOpened(null)
        setSubmenu(null)
        if (!editor.isDestroyed) editor.view.dom.focus({ preventScroll: true })
    }, [editor])

    useEffect(() => {
        const trigger = createVizelBlockMenuTriggerController({
            onOpen: (detail) => {
                if (detail.editor !== editor || !editor.isEditable) return
                focusSubmenuOnOpen.current = false
                setSubmenu(null)
                setOpened(detail)
            },
        })
        trigger.mount()
        return () => trigger.unmount()
    }, [editor])

    useLayoutEffect(() => {
        if (!opened || !menuRef.current) return
        const anchor = editor.view.dom.parentElement?.querySelector<HTMLElement>('[data-vizel-drag-handle]') ?? null
        const popover = createVizelPopoverController({
            getAnchor: () => anchor,
            getBody: () => menuRef.current,
            placement: 'bottom-start',
            onDismiss: closeMenu,
        })
        const { doc } = editor.state
        const { pos, node } = opened
        const highlight = doc.nodeAt(pos) === node
            ? DecorationSet.create(doc, [Decoration.node(pos, pos + node.nodeSize, { class: 'md-editor-block-highlight' })])
            : DecorationSet.empty
        editor.registerPlugin(new Plugin<DecorationSet>({
            key: blockHighlightKey,
            state: {
                init: () => highlight,
                apply: (transaction, decorations) => decorations.map(transaction.mapping, transaction.doc),
            },
            props: { decorations: (state) => blockHighlightKey.getState(state) },
        }))
        editor.commands.lockDragHandle()
        popover.mount()
        menuRef.current.querySelector<HTMLElement>(enabledItem)?.focus({ preventScroll: true })
        return () => {
            popover.unmount()
            if (editor.isDestroyed) return
            editor.unregisterPlugin(blockHighlightKey)
            editor.commands.unlockDragHandle()
        }
    }, [opened, editor, closeMenu])

    useLayoutEffect(() => {
        if (!submenu || !menuRef.current) return
        setFlipSubmenu(shouldFlipSubmenu(menuRef.current.getBoundingClientRect(), 200))
        if (focusSubmenuOnOpen.current) submenuRef.current?.querySelector<HTMLElement>(enabledItem)?.focus()
        focusSubmenuOnOpen.current = false
    }, [submenu])

    if (!opened) return null
    const { pos, node } = opened
    const spec = buildVizelBlockMenuSpec(blockMenuActions, getVizelTurnIntoOptions(editor, blockMenuNodeTypes), submenu === 'transform', blockMenuLocale)

    function openSubmenu(next: Submenu, focus: boolean) {
        if (submenu === next) {
            if (focus) submenuRef.current?.querySelector<HTMLElement>(enabledItem)?.focus()
            return
        }
        focusSubmenuOnOpen.current = focus
        setSubmenu(next)
    }

    function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (!(event.target instanceof HTMLElement)) return
        const activeMenu = event.target.closest('[role="menu"]')
        if (!activeMenu) return

        const trigger = event.target.dataset.blockSubmenu
        if (event.key === 'ArrowRight' && (trigger === 'insert' || trigger === 'transform')) {
            event.preventDefault()
            openSubmenu(trigger, true)
            return
        }
        if (event.key === 'ArrowLeft' && activeMenu === submenuRef.current) {
            event.preventDefault()
            setSubmenu(null)
            menuRef.current?.querySelector<HTMLElement>(`[data-block-submenu="${submenu}"]`)?.focus()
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

    return (
        <div ref={menuRef} className="vizel-block-menu md-editor-block-menu" {...spec.root} data-vizel-block-menu="" onKeyDown={handleMenuKeyDown}>
            {spec.sections.map((section, index) => (
                <div key={section.key}>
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
                onMouseEnter={() => openSubmenu('transform', false)}
                onClick={() => openSubmenu('transform', true)}
            />
            {onInsertImage && (
                <MenuItem
                    icon="plus"
                    label="插入"
                    className="vizel-block-menu-submenu-trigger"
                    data-block-submenu="insert"
                    aria-haspopup="menu"
                    aria-expanded={submenu === 'insert'}
                    onMouseEnter={() => openSubmenu('insert', false)}
                    onClick={() => openSubmenu('insert', true)}
                />
            )}
            {submenu && (submenu === 'insert' || spec.submenu.sections.length > 0) && (
                <div
                    ref={submenuRef}
                    className={`vizel-block-menu-submenu${flipSubmenu ? ' vizel-block-menu-submenu--left' : ''}`}
                    role="menu"
                    data-submenu={submenu}
                    aria-label={submenu === 'insert' ? '插入' : spec.submenu.root['aria-label']}
                >
                    {submenu === 'insert' ? (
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
                            onInsertImage?.(position)
                        }} />
                    ) : spec.submenu.sections.flatMap((section) => section.items.map(({ key, data: { nodeType } }) => (
                        <MenuItem key={key} icon={nodeType.icon} label={nodeType.label} onClick={() => {
                            editor.chain().focus().setNodeSelection(pos).run()
                            nodeType.command(editor)
                            closeMenu()
                        }} />
                    )))}
                </div>
            )}
        </div>
    )
}
