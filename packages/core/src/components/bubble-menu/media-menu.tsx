import { Popover } from '@base-ui/react/popover'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection, Selection } from '@tiptap/pm/state'
import { useEditorState, type Editor } from '@tiptap/react'
import { useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { LuImagePlus, LuMoveHorizontal, LuPencil, LuTrash2 } from 'react-icons/lu'
import { createEditorAsset } from '../../extensions/editor-asset'
import type { MediaKind } from '../../extensions/media'
import type { MediaWidth } from '../../extensions/media-width'
import { trackEditorPosition } from '../../extensions/track-editor-position'
import { AssetActionsContext } from '../editor-controls'
import { useMediaHover } from './use-media-hover'
import WidthDialog, { type WidthKind } from './width-dialog'

type Props = {
    editor: Editor
    viewportPaddingTop: number
    portalContainer: RefObject<HTMLDivElement | null>
    dialogOpen: boolean
    onReplaceImage: (position: number) => void
    onReplaceMedia: (kind: MediaKind, position: number) => void
}

type Target = { kind: WidthKind; position: number; node: ProseMirrorNode; frame: HTMLElement }
type WidthDraft = Pick<Target, 'kind' | 'node' | 'frame'> & { editor: Editor; tracking: ReturnType<typeof trackEditorPosition> }

const labels = { image: '图片', audio: '音频', video: '视频' }
const staleWidthMessage = '原媒体已变更，请关闭弹窗后重试。'

function isMediaKind(kind: string | undefined): kind is WidthKind {
    return kind === 'image' || kind === 'audio' || kind === 'video'
}

function getTarget(editor: Editor, position: number): Target | null {
    const node = editor.state.doc.nodeAt(position)
    if (!node || !isMediaKind(node.type.name)) return null

    const frame = editor.view.nodeDOM(position)
    if (!(frame instanceof HTMLElement)) return null

    return { kind: node.type.name, position, node, frame }
}

function getFrameTarget(editor: Editor, frame: HTMLElement | null): Target | null {
    if (!frame || !editor.view.dom.contains(frame)) return null

    const target = getTarget(editor, editor.view.posAtDOM(frame, 0, -1))
    return target?.frame === frame ? target : null
}

function clearMediaSelection(editor: Editor) {
    if (editor.isDestroyed || !editor.isEditable) return

    const { selection, tr } = editor.state
    if (!(selection instanceof NodeSelection) || !isMediaKind(selection.node.type.name)) return

    const next = Selection.near(selection.$to)
    if (!next.eq(selection)) editor.view.dispatch(tr.setSelection(next))
}

export default function MediaMenu({ editor, viewportPaddingTop, portalContainer, dialogOpen, onReplaceImage, onReplaceMedia }: Props) {
    const renderAssetActions = useContext(AssetActionsContext)
    const menu = useRef<HTMLDivElement>(null)
    const widthDialog = useRef<HTMLDialogElement>(null)
    const [focusedTarget, setFocusedTarget] = useState<Target | null>(null)
    const [widthDialogDraft, setWidthDraft] = useState<WidthDraft | null>(null)
    const widthDraft = widthDialogDraft?.editor === editor ? widthDialogDraft : null
    const enabled = editor.isEditable && !dialogOpen && !widthDraft
    const { hoveredFrame, showSelectionActions, clearHover, scheduleClose, onMenuPointerEnter, onMenuPointerLeave } = useMediaHover(editor, menu, enabled)
    const target = useEditorState({
        editor,
        selector: ({ editor }) => {
            if (!enabled || editor.isDestroyed) return null
            const live = getFrameTarget(editor, focusedTarget?.frame ?? hoveredFrame)
            if (focusedTarget) return live?.node === focusedTarget.node ? live : null
            if (live || !showSelectionActions) return live

            const { selection } = editor.state
            return selection instanceof NodeSelection && isMediaKind(selection.node.type.name)
                ? getTarget(editor, selection.from)
                : null
        },
        equalityFn: (a, b) => a === b || (!!a && !!b && a.node === b.node && a.position === b.position && a.frame === b.frame),
    })
    const toolsFrame = target?.frame

    useLayoutEffect(() => {
        if (!toolsFrame) return
        toolsFrame.setAttribute('data-media-tools-visible', '')
        return () => toolsFrame.removeAttribute('data-media-tools-visible')
    }, [toolsFrame])

    useLayoutEffect(() => {
        if (!focusedTarget || toolsFrame) return

        // The focused media was removed or the menu was closed. Release focus before showing another target.
        menu.current?.querySelector<HTMLElement>(':focus')?.blur()
        clearHover()
        setFocusedTarget(null)
    }, [focusedTarget, toolsFrame, clearHover])

    useLayoutEffect(() => () => widthDraft?.tracking.stop(), [widthDraft])

    useEffect(() => {
        const { dom } = editor.view
        const { ownerDocument } = dom

        function onOutsideInteraction(event: Event) {
            const path = event.composedPath()
            if (path.includes(dom) || (menu.current && path.includes(menu.current)) ||
                (widthDialog.current && path.includes(widthDialog.current))) return

            clearMediaSelection(editor)
        }

        ownerDocument.addEventListener('pointerdown', onOutsideInteraction, true)
        ownerDocument.addEventListener('focusin', onOutsideInteraction, true)
        return () => {
            ownerDocument.removeEventListener('pointerdown', onOutsideInteraction, true)
            ownerDocument.removeEventListener('focusin', onOutsideInteraction, true)
        }
    }, [editor])

    function runAction(action: (target: Target) => void) {
        if (!target || editor.isDestroyed || !editor.isEditable) return

        const live = getFrameTarget(editor, target.frame)
        if (!live || live.node !== target.node) return

        clearHover()
        setFocusedTarget(null)
        action(live)
    }

    function openWidthDialog({ kind, node, frame, position }: Target) {
        const tracking = trackEditorPosition(editor, position, 1)
        setWidthDraft({ kind, node, frame, editor, tracking })
    }

    function applyWidth(width: MediaWidth | null): string | null {
        if (!widthDraft || editor.isDestroyed || !editor.isEditable) return staleWidthMessage

        const { node, kind, tracking } = widthDraft
        const { doc, position, deleted } = tracking.location
        if (doc !== editor.state.doc || deleted) return staleWidthMessage
        const current = doc.nodeAt(position)
        if (current?.type !== node.type || current.attrs.src !== node.attrs.src) return staleWidthMessage

        const transaction = editor.state.tr.setNodeAttribute(position, 'width', width)
        if (kind === 'image') transaction.setNodeAttribute(position, 'height', null)
        editor.view.dispatch(transaction)
        setWidthDraft(null)
        return null
    }

    const kind = target?.kind ?? 'image'
    const label = labels[kind]
    const ReplaceIcon = kind === 'image' ? LuImagePlus : LuPencil

    return (
        <>
            <Popover.Root open={target !== null} onOpenChange={(open, details) => {
                if (!open && details.reason === 'escape-key') {
                    clearHover()
                    setFocusedTarget(null)
                    clearMediaSelection(editor)
                }
            }}>
                <Popover.Portal container={portalContainer}>
                    <Popover.Positioner
                        ref={menu}
                        anchor={toolsFrame ?? null}
                        positionMethod="fixed"
                        side="top"
                        sideOffset={6}
                        collisionPadding={{ top: viewportPaddingTop + 8, right: 8, bottom: 8, left: 8 }}
                        className="md-editor-media-positioner"
                        onPointerEnter={onMenuPointerEnter}
                        onPointerLeave={onMenuPointerLeave}
                    >
                        <Popover.Popup
                            className={`md-editor-bubble-menu md-editor-${kind === 'image' ? 'image' : 'media'}-menu`}
                            role="group"
                            aria-label={`${label}操作`}
                            initialFocus={false}
                            finalFocus={false}
                            onFocus={() => {
                                if (target) setFocusedTarget(current => current ?? target)
                            }}
                            onBlur={(event) => {
                                if (event.currentTarget.contains(event.relatedTarget)) return
                                setFocusedTarget(null)
                                scheduleClose()
                            }}
                        >
                            <button type="button" aria-label={`替换${label}`} onClick={() => runAction(({ kind, position }) => {
                                if (kind === 'image') onReplaceImage(position)
                                else onReplaceMedia(kind, position)
                            })}>
                                <ReplaceIcon aria-hidden="true" />
                                替换
                            </button>
                            <button type="button" aria-label={`调整${label}宽度`} onClick={() => runAction(openWidthDialog)}>
                                <LuMoveHorizontal aria-hidden="true" />
                                宽度
                            </button>
                            {target && renderAssetActions?.(createEditorAsset(editor, target.kind, target.node,
                                () => getFrameTarget(editor, target.frame)?.position))}
                            <button type="button" aria-label={`删除${label}`} onClick={() => runAction(({ position, node }) => {
                                editor.chain().focus().deleteRange({ from: position, to: position + node.nodeSize }).run()
                            })}>
                                <LuTrash2 aria-hidden="true" />
                                删除
                            </button>
                        </Popover.Popup>
                    </Popover.Positioner>
                </Popover.Portal>
            </Popover.Root>
            {widthDraft && (
                <WidthDialog
                    kind={widthDraft.kind}
                    frame={widthDraft.frame}
                    savedWidth={widthDraft.node.attrs.width}
                    savedHeight={widthDraft.node.attrs.height}
                    dialogRef={widthDialog}
                    onApply={applyWidth}
                    onDismiss={() => setWidthDraft(null)}
                />
            )}
        </>
    )
}
