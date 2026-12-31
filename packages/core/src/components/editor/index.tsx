import { Tiptap, useEditor, type Editor as TiptapEditor, type NodeConfig, type UseEditorOptions } from '@tiptap/react'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state'
import { cellAround } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions } from '@vizel/core'
import { useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { EditableAttachment } from '../../extensions/attachment-view'
import MarkdownCodeBlock from '../../extensions/code-block'
import type { CustomBlockDefinition } from '../../extensions/custom-block/registry'
import { CustomBlocksContext, useCustomBlocks } from '../../extensions/custom-block/view'
import EditableCallout from '../../extensions/editable-callout'
import EditableDiagram from '../../extensions/editable-diagram'
import { EditableTab, EditableTabs } from '../../extensions/editable-tabs'
import type { EditorAsset } from '../../extensions/editor-asset'
import EditorMarkdown from '../../extensions/editor-markdown'
import MarkdownHeading, { type EditorOutlineItem } from '../../extensions/editor-outline'
import MarkdownImage, { insertImages, readImageUrl } from '../../extensions/image'
import MarkdownInlineMath from '../../extensions/inline-math'
import MarkdownLink from '../../extensions/link'
import MarkdownMathBlock from '../../extensions/math-block'
import { applyMathEdit, canPlaceMath, isMathSelection, type MathKind, type MathRanges } from '../../extensions/math-edit'
import { mediaExtensions, readMediaUrl } from '../../extensions/media'
import { fileLabels, getUploadFileKind } from '../../extensions/media-file'
import { applyMediaInsertion } from '../../extensions/media-insert'
import MarkdownParagraph from '../../extensions/paragraph'
import { taskListExtensions } from '../../extensions/task-list'
import { textColorExtensions } from '../../extensions/text-colors'
import { trackEditorPosition } from '../../extensions/track-editor-position'
import UploadPlaceholder, { type UploadKind } from '../../extensions/upload-placeholder'
import { useActiveAnchor } from '../../hooks/use-active-anchor'
import { useEditorOutline } from '../../hooks/use-editor-outline'
import { useFileUpload, type FileUploadHandler } from '../../hooks/use-file-upload'
import { installKeyboardScrollRestore, resolveEditorScrollTarget, type EditorScrollMode } from '../../scroll-target'
import BlockMenu, { createBlockMenuDragHandle, createTableBlockMenuHandle } from '../block-menu'
import BubbleMenu from '../bubble-menu'
import { AssetActionsContext, EditorControlsContext } from '../editor-controls'
import MathBlockDialog, { type MathDraft } from '../math-block-dialog'
import MediaDialog from '../media-dialog'
import { handleBlockKeyDown, isBeforeBlock } from './block-selection'

const starterKit = StarterKit.configure({
    heading: false,
    paragraph: false,
    codeBlock: false,
    link: false,
    dropcursor: { color: 'color-mix(in srgb, var(--vizel-primary) 45%, transparent)', width: 2 },
})
const [table, ...tableParts] = createVizelTableExtensions({ controls: false })
const markdownTable = table.extend({
    addNodeView() {
        const createTableView = this.parent?.()
        if (!createTableView) return null

        return (props) => {
            const tableView = createTableView(props)
            const { ownerDocument } = props.view.dom
            const container = ownerDocument.createElement('div')
            const handle = createTableBlockMenuHandle(props.editor, ownerDocument, props.getPos)
            container.className = 'md-editor-table-block'
            container.append(handle, tableView.dom)
            return {
                dom: container,
                contentDOM: tableView.contentDOM,
                update: tableView.update?.bind(tableView),
                stopEvent: (event) => handle.contains(event.target as Node),
                ignoreMutation: (mutation) => mutation.target === container || handle.contains(mutation.target)
                    || tableView.ignoreMutation?.(mutation) === true,
                destroy: tableView.destroy?.bind(tableView),
            }
        }
    },
    addProseMirrorPlugins() {
        return [
            ...(this.parent?.() ?? []),
            new Plugin({
                props: {
                    decorations({ doc, selection }) {
                        // 拖选文字时只显示文字选区，避免再叠加整格高亮。
                        if (!(selection instanceof TextSelection) || !selection.$cursor) return null

                        const cell = cellAround(selection.$from)
                        const node = cell?.nodeAfter
                        if (!cell || !node) return null

                        return DecorationSet.create(doc, [
                            Decoration.node(cell.pos, cell.pos + node.nodeSize, { class: 'md-editor-active-table-cell' }),
                        ])
                    },
                },
            }),
        ]
    },
} satisfies Partial<NodeConfig>).configure({ renderWrapper: true, allowTableNodeSelection: true })
const markdownTables = [markdownTable, ...tableParts]
const staleSourceDraftMessage = '文档内容已变化，请关闭弹窗后重试。'

export type EditorTheme = 'light' | 'dark'

type SourceDraft = {
    editor: TiptapEditor
    kind: UploadKind
    target: ReturnType<typeof trackEditorPosition>
    insideText: boolean
    replace?: ProseMirrorNode
}

type EditorProps = Pick<UseEditorOptions, 'onCreate' | 'onUpdate'> & {
    /** Markdown loaded when the editor is created. */
    defaultValue?: string
    /** Register reference blocks and editable Markdown containers at creation. */
    customBlocks?: readonly CustomBlockDefinition[]
    /** Enables document editing and editing menus. Defaults to true. */
    editable?: boolean
    /** Sets the theme for this editor. Defaults to light. */
    theme?: EditorTheme
    /** Uses the page or the editor itself as the scrolling surface. Defaults to the editor. */
    scrollMode?: EditorScrollMode
    /** Emits the initial outline and changes to the headings. */
    onOutlineChange?: (outline: EditorOutlineItem[]) => void
    /** Emits the currently visible outline anchor, or null when there are no headings. */
    onActiveAnchorChange?: (id: string | null) => void
    /** Returns the uploaded URL and optionally the processed file's metadata. */
    onUpload?: FileUploadHandler
    /** Return null to use the default upload error message. */
    renderUploadError?: (error: Error, dismiss: () => void) => ReactNode
    /** Adds actions to media menus and attachment cards while editing. */
    renderAssetActions?: (asset: EditorAsset) => ReactNode
    /** Receives images pasted or dropped into the editable document. */
    onImageFiles?: (files: File[], position: number) => void
    /** Overrides the built-in image insertion dialog for the requested position. */
    onInsertImage?: (position: number) => void
    /** Overrides the built-in replacement dialog for the selected image node. */
    onReplaceImage?: (position: number) => void
}

function Editor({
    defaultValue = 'Hello World!',
    customBlocks,
    editable = true,
    theme = 'light',
    scrollMode = 'editor',
    onCreate,
    onUpdate,
    onOutlineChange,
    onActiveAnchorChange,
    onUpload,
    renderUploadError,
    renderAssetActions,
    onImageFiles,
    onInsertImage,
    onReplaceImage,
}: EditorProps): ReactElement | null {
    const custom = useCustomBlocks(customBlocks)
    const [dragHandle] = useState(createBlockMenuDragHandle)
    const editorRef = useRef<TiptapEditor | null>(null)
    const [sourceDialog, setSourceDialog] = useState<SourceDraft | null>(null)
    const activeSourceDraft = useRef<SourceDraft | null>(null)
    const [mathDraft, setMathDraft] = useState<MathDraft | null>(null)
    const [mathExtensions] = useState(() => [
        MarkdownMathBlock.configure({ onClick: selectMath }),
        MarkdownInlineMath.configure({ onClick: selectMath }),
    ])
    const portalContainer = useRef<HTMLDivElement>(null)
    const editorControls = useMemo(() => ({ editable, theme, portalContainer }), [editable, theme])

    function openMath(kind: MathKind, ranges: MathRanges, node?: ProseMirrorNode): boolean {
        const instance = editorRef.current
        if (!instance?.isEditable || instance.isDestroyed) return false
        const { doc } = instance.state
        if (!canPlaceMath(doc, ranges[kind], kind)) return false

        setMathDraft({
            kind,
            latex: node?.attrs.latex,
            blockAllowed: canPlaceMath(doc, ranges.block, 'block'),
            apply(latex: string, nextKind: MathKind) {
                if (!instance.isEditable || instance.isDestroyed || instance.state.doc !== doc) return false
                if (node && nextKind === kind && latex === node.attrs.latex) return true

                return instance.chain().focus().command(({ tr }) => applyMathEdit(tr, ranges[nextKind], nextKind, latex)).scrollIntoView().run()
            },
        })
        return true
    }

    function editMath(node: ProseMirrorNode, pos: number): boolean {
        const kind = node.type.name === 'inlineMath' ? 'inline' : 'block'
        const range = { from: pos, to: pos + node.nodeSize }
        return openMath(kind, { inline: range, block: range }, node)
    }

    function selectMath(node: ProseMirrorNode, pos: number) {
        const instance = editorRef.current
        if (!instance?.isEditable || instance.isDestroyed || instance.state.doc.nodeAt(pos) !== node) return

        instance.view.focus()
        instance.commands.setNodeSelection(pos)
    }

    function receiveFiles(files: FileList | undefined, position: number): boolean {
        if (!editable || !files?.length || (!onUpload && !onImageFiles)) return false

        const images: File[] = []
        const batch: File[] = []
        for (const file of files) {
            if (onImageFiles && getUploadFileKind(file) === 'image') images.push(file)
            else if (onUpload) batch.push(file)
        }
        if (batch.length) uploads.onFiles(batch, position)
        if (images.length) onImageFiles?.(images, position)
        return batch.length > 0 || images.length > 0
    }

    const editor = useEditor({
        extensions: [starterKit, ...textColorExtensions, MarkdownParagraph, MarkdownHeading, MarkdownCodeBlock, MarkdownLink, EditableAttachment, EditableDiagram, ...mathExtensions, MarkdownImage, UploadPlaceholder, ...mediaExtensions, EditableCallout, EditableTabs, EditableTab, ...markdownTables, ...taskListExtensions, ...custom.extensions, EditorMarkdown, dragHandle],
        content: defaultValue,
        contentType: 'markdown',
        editable,
        onCreate,
        onUpdate(event) {
            const { transaction, appendedTransactions } = event
            if (transaction.docChanged || appendedTransactions.some(transaction => transaction.docChanged)) onUpdate?.(event)
        },
        editorProps: {
            handleKeyDown: (view, event) => {
                if (handleBlockKeyDown(view, event)) return true
                const { selection } = view.state
                return event.key === 'Enter' && !event.isComposing && isMathSelection(selection) && editMath(selection.node, selection.from)
            },
            handleDOMEvents: {
                contextmenu: (view, event) => {
                    if (!view.editable || view.composing || event.button === 2) return false

                    // Releasing a selection handle can fire contextmenu without a touch pointer type.
                    const touchOnly = view.dom.ownerDocument.defaultView?.matchMedia('(hover: none) and (pointer: coarse)').matches
                    if (!touchOnly) return false

                    // The DOM range can change before ProseMirror updates its selection.
                    const selection = (view.root as Document).getSelection()
                    if (!selection || selection.isCollapsed || !view.dom.contains(selection.anchorNode) ||
                        !view.dom.contains(selection.focusNode) || !selection.toString()) return false

                    event.preventDefault()
                    return true
                },
            },
            handlePaste: (view, event) => receiveFiles(event.clipboardData?.files, view.state.selection.from),
            handleDrop: (view, event, _slice, moved) => {
                // Internal image drags can also carry a File. Leave those to ProseMirror.
                const data = event.dataTransfer
                if (moved || !data?.files.length || data.types.includes('application/x-prosemirror-slice')) return false
                const drop = view.posAtCoords({ left: event.clientX, top: event.clientY })
                return receiveFiles(data.files, drop?.pos ?? view.state.selection.from)
            },
            attributes: ({ selection }) => ({
                class: isBeforeBlock(selection) ? 'md-editor-content md-editor-before-block' : 'md-editor-content',
                'data-md-editor-scroll-mode': scrollMode,
            }),
        },
    })

    const uploads = useFileUpload(editor, editable, onUpload)
    const sourceDraft = sourceDialog?.editor === editor ? sourceDialog : null

    function stopSourceTracking() {
        activeSourceDraft.current?.target.stop()
        activeSourceDraft.current = null
    }

    function closeSourceDialog() {
        const draft = activeSourceDraft.current
        stopSourceTracking()
        setSourceDialog(null)
        if (draft?.kind === 'image' && draft.replace && draft.editor.isEditable && !draft.editor.isDestroyed) {
            const { doc, position, deleted } = draft.target.location
            const { selection } = draft.editor.state
            const afterImage = doc === draft.editor.state.doc && !deleted && selection instanceof NodeSelection && selection.from === position
                ? selection.to
                : undefined
            draft.editor.commands.focus(afterImage, { scrollIntoView: false })
        }
    }

    function openSourceDialog(instance: TiptapEditor, kind: UploadKind, position: number, replace?: ProseMirrorNode) {
        stopSourceTracking()
        const draft: SourceDraft = {
            editor: instance,
            kind,
            target: trackEditorPosition(instance, position, replace ? 1 : -1),
            insideText: !replace && instance.state.doc.resolve(position).parent.inlineContent,
            replace,
        }
        activeSourceDraft.current = draft
        setSourceDialog(draft)
    }

    function openInsertSourceDialog(kind: UploadKind, position: number) {
        if (editor?.isEditable && !editor.isDestroyed) openSourceDialog(editor, kind, position)
    }

    function openReplaceSourceDialog(kind: UploadKind, position: number) {
        if (!editor?.isEditable || editor.isDestroyed) return
        const replace = editor.state.doc.nodeAt(position)
        if (replace?.type.name === kind) openSourceDialog(editor, kind, position, replace)
    }

    function getSourceTarget() {
        if (!sourceDraft || sourceDraft !== activeSourceDraft.current || !sourceDraft.editor.isEditable || sourceDraft.editor.isDestroyed) return null

        const { editor: instance, kind, target, insideText, replace } = sourceDraft
        const { position, doc, deleted, deletedAcross } = target.location
        // A text caret can survive deletion on one side. A node or block edge follows its associated side.
        if (doc !== instance.state.doc || (insideText ? deletedAcross : deleted)) return null

        const current = replace ? doc.nodeAt(position) : null
        if (replace && (current?.type !== replace.type || current.attrs.src !== replace.attrs.src)) return null
        return { editor: instance, kind, position, replace: current ?? undefined }
    }

    function saveImageLink(url: string): string | null {
        const target = getSourceTarget()
        if (target?.kind !== 'image') return staleSourceDraftMessage

        const { editor: instance, position, replace } = target
        if (replace && url === (replace.attrs.src ?? '')) {
            closeSourceDialog()
            return null
        }
        const address = url.trim()
        const src = /^(?:https?:\/\/|(?:\.{1,2})?\/)/i.test(address)
            ? readImageUrl(address, instance.view.dom.ownerDocument.baseURI)
            : null
        if (!src) return '请输入有效的图片地址，例如 https://example.com/image.png。'

        if (replace) {
            if (src !== replace.attrs.src) instance.view.dispatch(instance.state.tr.setNodeAttribute(position, 'src', src))
        } else if (!insertImages(instance, position, [{ src, alt: '' }], { fromBlockMenu: true })) {
            return '无法在当前位置插入图片。'
        }

        closeSourceDialog()
        return null
    }

    function uploadLocalMedia(file: File): string | null {
        const target = getSourceTarget()
        if (!target) return staleSourceDraftMessage
        const { kind, position, replace } = target
        const error = uploads.uploadFiles([file], { kind, position, replace, fromBlockMenu: !replace })
        if (error) return error

        closeSourceDialog()
        return null
    }

    function saveMediaLink(url: string): string | null {
        const target = getSourceTarget()
        if (!target || target.kind === 'image') return staleSourceDraftMessage

        const { editor: instance, kind, position, replace } = target
        const label = fileLabels[kind]
        const src = readMediaUrl(url, instance.view.dom.ownerDocument.baseURI)
        if (!src) return `请输入有效的${label}地址。`

        if (replace) {
            if (src !== replace.attrs.src) instance.view.dispatch(instance.state.tr.setNodeAttribute(position, 'src', src))
        } else {
            const transaction = instance.state.tr
            if (!applyMediaInsertion(transaction, position, kind, src)) return `无法在当前位置插入${label}。`
            instance.view.dispatch(transaction)
            instance.commands.focus(undefined, { scrollIntoView: false })
        }

        closeSourceDialog()
        return null
    }

    useLayoutEffect(() => {
        editorRef.current = editor
        return () => {
            editorRef.current = null
            stopSourceTracking()
        }
    }, [editor])

    useLayoutEffect(() => {
        if (!editor || editor.isEditable === editable) return

        // Resizable image views update their handles through Tiptap's update event.
        editor.setEditable(editable)
        if (!editable) {
            closeSourceDialog()
            setMathDraft(null)
        }
        // Start with a fresh hover target when editing resumes.
        editor.commands.setMeta('hideDragHandle', true)
    }, [editor, editable])

    useLayoutEffect(() => {
        if (editor && !editor.isDestroyed) return installKeyboardScrollRestore(editor.view.dom)
    }, [editor])

    useEditorOutline(editor, onOutlineChange)
    useActiveAnchor(editor, scrollMode, onActiveAnchorChange)

    if (!editor) return null

    return (
        <Tiptap editor={editor}>
            <div ref={portalContainer} className="md-editor-theme" data-vizel-theme={theme}>
                <AssetActionsContext.Provider value={renderAssetActions}>
                    <EditorControlsContext.Provider value={editorControls}>
                        <CustomBlocksContext.Provider value={custom.blocks}>
                            <Tiptap.Content className="md-editor" />
                        </CustomBlocksContext.Provider>
                    </EditorControlsContext.Provider>
                    {editable && (
                        <>
                            <BlockMenu
                                customBlocks={custom.blocks}
                                editor={editor}
                                portalContainer={portalContainer}
                                onInsertImage={onInsertImage ?? (position => openInsertSourceDialog('image', position))}
                                onInsertMedia={openInsertSourceDialog}
                                onInsertMath={(ranges) => openMath('block', ranges)}
                            />
                            <BubbleMenu
                                editor={editor}
                                scrollTarget={resolveEditorScrollTarget(editor.view.dom, scrollMode)}
                                portalContainer={portalContainer}
                                dialogOpen={!!(sourceDraft || mathDraft)}
                                onEditMath={editMath}
                                onReplaceImage={onReplaceImage ?? (position => openReplaceSourceDialog('image', position))}
                                onReplaceMedia={openReplaceSourceDialog}
                            />
                            {sourceDraft && (
                                <MediaDialog
                                    key={sourceDraft.kind}
                                    kind={sourceDraft.kind}
                                    initialUrl={sourceDraft.replace ? sourceDraft.replace.attrs.src ?? '' : undefined}
                                    onUpload={onUpload ? uploadLocalMedia : undefined}
                                    onSubmit={sourceDraft.kind === 'image' ? saveImageLink : saveMediaLink}
                                    onClose={closeSourceDialog}
                                />
                            )}
                            {mathDraft && <MathBlockDialog draft={mathDraft} onClose={() => setMathDraft(null)} />}
                            {uploads.error && (renderUploadError?.(uploads.error, uploads.dismissError) ?? (
                                <p className="md-editor-upload-status" role="alert">{uploads.error.message || '文件上传失败，请重试。'}</p>
                            ))}
                        </>
                    )}
                </AssetActionsContext.Provider>
            </div>
        </Tiptap>
    )
}

export default Editor
