import { NodeViewWrapper, ReactNodeViewRenderer, useEditorState, type NodeViewProps } from '@tiptap/react'
import { useContext, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import {
    LuDownload, LuFile, LuFileArchive, LuFileAudio, LuFileChartPie, LuFileCode, LuFileImage,
    LuFilePenLine, LuFileSpreadsheet, LuFileText, LuFileVideo, LuPencil,
} from 'react-icons/lu'
import { AssetActionsContext, EditorControlsContext } from '../components/editor-controls'
import { applyAttachmentRename, Attachment, getCurrentAttachment } from './attachment'
import { createEditorAsset, type EditorAsset } from './editor-asset'
import { isPlainClick, placeTextCaret } from './inline-caret'
import { mediaFileExtensions } from './media-file'
import { readMediaUrl } from './media-markdown'
import './attachment-view.css'

const attachmentIcons = [
    { extensions: ['.zip', '.rar', '.7z', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.zst'], icon: LuFileArchive },
    { extensions: ['.pdf', '.txt', '.md', '.markdown', '.log'], icon: LuFileText },
    { extensions: ['.doc', '.docx', '.odt', '.rtf', '.wps'], icon: LuFilePenLine },
    { extensions: ['.xls', '.xlsx', '.ods', '.csv', '.tsv', '.et'], icon: LuFileSpreadsheet },
    { extensions: ['.ppt', '.pptx', '.odp', '.key', '.dps'], icon: LuFileChartPie },
    { extensions: ['.html', '.css', '.js', '.jsx', '.ts', '.tsx', '.json', '.xml', '.yaml', '.yml', '.py', '.go', '.java', '.sql'], icon: LuFileCode },
    { extensions: mediaFileExtensions.image, icon: LuFileImage },
    { extensions: mediaFileExtensions.audio, icon: LuFileAudio },
    { extensions: mediaFileExtensions.video, icon: LuFileVideo },
]

function getAttachmentIcon(name: string) {
    const dot = name.lastIndexOf('.')
    if (dot <= 0) return LuFile
    const extension = name.slice(dot).toLowerCase()
    return attachmentIcons.find(({ extensions }) => extensions.includes(extension))?.icon ?? LuFile
}

function RenameField({ name, onCommit, selectCard }: {
    name: string
    onCommit: (value: string) => void
    selectCard: () => void
}) {
    const input = useRef<HTMLInputElement>(null)

    useLayoutEffect(() => {
        const field = input.current
        if (!field) return
        field.focus({ preventScroll: true })
        const extension = name.lastIndexOf('.')
        field.setSelectionRange(0, extension > 0 ? extension : name.length)
    }, [name])

    function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return
        event.preventDefault()
        if (event.key === 'Escape') event.currentTarget.value = name
        event.currentTarget.blur()
        selectCard()
    }

    return (
        <span className="md-editor-attachment-rename-field">
            <span className="md-editor-attachment-name" aria-hidden="true">{name}</span>
            <input
                ref={input}
                aria-label="附件显示名称"
                className="md-editor-attachment-name-input"
                defaultValue={name}
                onBlur={event => onCommit(event.currentTarget.value.trim())}
                onKeyDown={handleKeyDown}
            />
        </span>
    )
}

type AttachmentActionsProps = Pick<NodeViewProps, 'editor' | 'node' | 'getPos'> & {
    render: (asset: EditorAsset) => ReactNode
}

function AttachmentActions({ editor, node, getPos, render }: AttachmentActionsProps) {
    const current = useEditorState({
        editor,
        selector: () => {
            if (editor.isDestroyed) return null
            const position = getPos()
            return position === undefined ? null : getCurrentAttachment(editor.state.doc, position, node)
        },
        // Refresh the action on an equal node's replacement. Pending actions keep their original node.
        equalityFn: Object.is,
    })
    return current && render(createEditorAsset(editor, 'attachment', current, getPos))
}

function AttachmentCard({ node, editor, getPos, selected }: NodeViewProps) {
    const { url } = node.attrs
    const name = typeof node.attrs.name === 'string' && node.attrs.name ? node.attrs.name : '附件'
    const FileIcon = getAttachmentIcon(name)
    const editable = useContext(EditorControlsContext)?.editable ?? editor.isEditable
    const renderAssetActions = useContext(AssetActionsContext)
    const [renaming, setRenaming] = useState(false)
    const touchEdge = useRef<'before' | 'after' | null>(null)
    const href = readMediaUrl(url)

    useLayoutEffect(() => {
        setRenaming(false)
    }, [editable, name, url])

    function selectCard() {
        if (editor.isDestroyed || !editor.isEditable) return
        const position = getPos()
        if (position === undefined || editor.state.doc.nodeAt(position)?.type !== node.type) return
        editor.commands.setNodeSelection(position)
        editor.view.focus()
    }

    function finishRename(value: string) {
        setRenaming(false)
        if (!value || value === name || editor.isDestroyed || !editor.isEditable) return
        const { tr } = editor.state
        if (applyAttachmentRename(tr, getPos(), node, value)) editor.view.dispatch(tr)
    }

    function edgeAt(wrapper: HTMLElement, x: number) {
        const card = wrapper.firstElementChild!.getBoundingClientRect()
        if (x >= card.left && x <= card.right) return null
        const rtl = wrapper.ownerDocument.defaultView?.getComputedStyle(wrapper).direction === 'rtl'
        return (x < card.left) !== rtl ? 'before' : 'after'
    }

    function placeEdgeCaret(event: MouseEvent<HTMLSpanElement>) {
        // 鼠标按下时直接定位，避免 WebKit 先选中整张卡片。触屏保留原始落点直到 click。
        const tap = touchEdge.current
        const click = event.type === 'click'
        if (click) touchEdge.current = null
        const side = tap ?? (!click && event.target === event.currentTarget ? edgeAt(event.currentTarget, event.clientX) : null)
        if (!side || !editable || !isPlainClick(event.nativeEvent) || editor.isDestroyed || !editor.isEditable) return
        const position = getPos()
        if (position === undefined || editor.state.doc.nodeAt(position)?.type !== node.type) return
        event.preventDefault()
        event.stopPropagation()
        if (tap && !click) return
        placeTextCaret(editor.view, side === 'before' ? position : position + node.nodeSize)
    }

    const label = <span className="md-editor-attachment-name" title={name}>{name}</span>
    return (
        <NodeViewWrapper as="span" className="md-editor-attachment" contentEditable={false}
            onPointerDown={(event: PointerEvent<HTMLSpanElement>) => {
                // Touch clicks can be retargeted to a nearby button after the original tap.
                touchEdge.current = event.pointerType === 'mouse' ? null : edgeAt(event.currentTarget, event.clientX)
            }}
            onPointerCancel={() => { touchEdge.current = null }}
            onMouseDownCapture={placeEdgeCaret}
            onClickCapture={placeEdgeCaret}>
            <span className="md-editor-attachment-card" data-selected={editable && selected || undefined}>
                <FileIcon className="md-editor-attachment-icon" aria-hidden="true" />
                {editable && renaming ? (
                    <RenameField name={name} onCommit={finishRename} selectCard={selectCard} />
                ) : editable ? (
                    <button type="button" className="md-editor-attachment-select" onClick={selectCard}
                        aria-label={`选中附件 ${name}`} aria-pressed={selected}>
                        {label}
                    </button>
                ) : label}
                {(editable || href) && <span className="md-editor-attachment-divider" aria-hidden="true" />}
                {editable && (
                    <button type="button" className="md-editor-attachment-action" aria-label="重命名附件"
                        title="重命名附件" data-renaming={renaming || undefined} onClick={() => setRenaming(true)}>
                        <LuPencil aria-hidden="true" />
                    </button>
                )}
                {editable && href && renderAssetActions && (
                    <AttachmentActions editor={editor} node={node} getPos={getPos} render={renderAssetActions} />
                )}
                {href && (
                    <a href={href} download={name} target="_blank" rel="noopener noreferrer" draggable={false}
                        className="md-editor-attachment-action" aria-label={`下载附件 ${name}`} title="下载附件">
                        <LuDownload aria-hidden="true" />
                    </a>
                )}
            </span>
        </NodeViewWrapper>
    )
}

export const EditableAttachment = Attachment.extend({
    addNodeView() {
        return ReactNodeViewRenderer(AttachmentCard, { as: 'span', className: 'md-editor-attachment-node' })
    },
})
